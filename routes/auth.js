const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { generateToken, authenticate } = require('../middleware/auth');
const { sendPasswordResetEmail } = require('../utils/emailService');

// ── Rate Limiter for auth routes (strict) ─────────────────────────────────────
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.AUTH_RATE_LIMIT_MAX || '10'),
  message: { ok: false, message: 'Too many attempts. Please try again in 15 minutes. / बहुत अधिक प्रयास। 15 मिनट बाद पुनः प्रयास करें।' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Stricter limiter for forgot password (prevent email spam)
const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // Only 3 reset requests per hour
  message: { ok: false, message: 'Too many password reset attempts. Please try again in 1 hour.' },
});

// ── Helper: Generate temporary password ──────────────────────────────────────
function generateTempPassword() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let pass = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) {
    pass += chars[bytes[i] % chars.length];
  }
  return pass;
}

// ── POST /api/auth/login ──────────────────────────────────────────────────────
router.post('/login', authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ ok: false, message: 'Email and password are required.' });
    }

    // Find user with password
    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+password +resetToken +resetTokenExpiry');
    if (!user) {
      return res.status(401).json({ ok: false, message: 'Invalid email or password. / गलत ईमेल या पासवर्ड।' });
    }

    // Check if account is locked
    if (user.isLocked()) {
      const lockMinutes = Math.ceil((user.lockUntil - Date.now()) / 60000);
      return res.status(423).json({
        ok: false,
        message: `Account locked. Try again in ${lockMinutes} minute(s). Too many failed attempts.`,
      });
    }

    // Verify password
    const isValid = await user.comparePassword(password);
    if (!isValid) {
      // Increment failed attempts
      user.loginAttempts = (user.loginAttempts || 0) + 1;
      if (user.loginAttempts >= 5) {
        user.lockUntil = new Date(Date.now() + 30 * 60 * 1000); // Lock for 30 minutes
        await user.save();
        return res.status(423).json({
          ok: false,
          message: 'Account locked for 30 minutes due to too many failed attempts.',
        });
      }
      await user.save();
      const remaining = 5 - user.loginAttempts;
      return res.status(401).json({
        ok: false,
        message: `Invalid password. ${remaining} attempt(s) remaining before account lock. / गलत पासवर्ड।`,
      });
    }

    // Successful login - reset attempts
    user.loginAttempts = 0;
    user.lockUntil = undefined;
    user.lastLogin = new Date();
    await user.save();

    const token = generateToken(user._id, user.email);

    res.json({
      ok: true,
      token,
      user: {
        id: user._id,
        email: user.email,
        role: user.role,
        shopName: user.shopName,
        lastLogin: user.lastLogin,
      },
      message: 'Login successful / लॉगिन सफल',
    });
  } catch (error) {
    console.error('[Auth] Login error:', error);
    res.status(500).json({ ok: false, message: 'Server error. Please try again.' });
  }
});

// ── POST /api/auth/forgot-password ───────────────────────────────────────────
router.post('/forgot-password', forgotPasswordLimiter, async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ ok: false, message: 'Email is required.' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+password');
    if (!user) {
      // Don't reveal if user exists - security best practice
      return res.json({
        ok: true,
        message: 'If this email is registered, a password reset has been sent to the recovery email. / यदि यह ईमेल पंजीकृत है, तो रिकवरी ईमेल पर भेजा गया है।',
      });
    }

    // Generate temporary password (server-side, secure)
    const tempPassword = generateTempPassword();

    // Hash and save the new temp password
    const salt = await bcrypt.genSalt(12);
    user.password = await bcrypt.hash(tempPassword, salt);

    // Generate reset token for tracking
    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    user.resetTokenExpiry = new Date(Date.now() + 15 * 60 * 1000); // 15 min expiry
    user.loginAttempts = 0; // Reset login attempts
    user.lockUntil = undefined;
    await user.save();

    // Send email to recovery address (shubhanshu97@gmail.com)
    await sendPasswordResetEmail({
      toEmail: process.env.ADMIN_RECOVERY_EMAIL || 'shubhanshu97@gmail.com',
      resetToken,
      userEmail: email,
      newTempPassword: tempPassword,
    });

    console.log(`[Auth] Password reset for ${email} → temp password sent to ${process.env.ADMIN_RECOVERY_EMAIL}`);

    res.json({
      ok: true,
      message: `Password reset! A new temporary password has been sent to the recovery email (${process.env.ADMIN_RECOVERY_EMAIL || 'shubhanshu97@gmail.com'}). / नया अस्थायी पासवर्ड रिकवरी ईमेल पर भेजा गया है।`,
      recoveryEmail: process.env.ADMIN_RECOVERY_EMAIL || 'shubhanshu97@gmail.com',
    });
  } catch (error) {
    console.error('[Auth] Forgot password error:', error);

    // Even if email fails, password was already reset
    if (error.message?.includes('SMTP') || error.message?.includes('nodemailer')) {
      return res.status(500).json({
        ok: false,
        message: 'Password was reset but email delivery failed. Please check SMTP settings.',
        emailError: true,
      });
    }

    res.status(500).json({ ok: false, message: 'Server error during password reset.' });
  }
});

// ── POST /api/auth/change-password ───────────────────────────────────────────
router.post('/change-password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ ok: false, message: 'New password must be at least 6 characters.' });
    }

    const user = await User.findById(req.userId).select('+password');
    if (!user) {
      return res.status(404).json({ ok: false, message: 'User not found.' });
    }

    // Verify current password if provided
    if (currentPassword) {
      const isValid = await user.comparePassword(currentPassword);
      if (!isValid) {
        return res.status(401).json({ ok: false, message: 'Current password is incorrect. / वर्तमान पासवर्ड गलत है।' });
      }
    }

    // Hash and save new password
    const salt = await bcrypt.genSalt(12);
    user.password = await bcrypt.hash(newPassword, salt);
    user.resetToken = undefined;
    user.resetTokenExpiry = undefined;
    await user.save();

    res.json({ ok: true, message: 'Password changed successfully! / पासवर्ड सफलतापूर्वक बदला गया!' });
  } catch (error) {
    console.error('[Auth] Change password error:', error);
    res.status(500).json({ ok: false, message: 'Server error.' });
  }
});

// ── GET /api/auth/me ──────────────────────────────────────────────────────────
router.get('/me', authenticate, async (req, res) => {
  res.json({
    ok: true,
    user: {
      id: req.user._id,
      email: req.user.email,
      role: req.user.role,
      shopName: req.user.shopName,
      lastLogin: req.user.lastLogin,
    },
  });
});

// ── POST /api/auth/logout ─────────────────────────────────────────────────────
router.post('/logout', authenticate, async (req, res) => {
  // JWT is stateless - client just needs to delete the token
  // Here we can optionally add token to a blacklist if needed
  res.json({ ok: true, message: 'Logged out successfully. / सफलतापूर्वक लॉगआउट।' });
});

module.exports = router;
