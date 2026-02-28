const jwt = require('jsonwebtoken');
const User = require('../models/User');

// ── Verify JWT Token ───────────────────────────────────────────────────────────
async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ ok: false, message: 'No token provided. Please login.' });
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
      return res.status(401).json({ ok: false, message: 'Invalid token format.' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findById(decoded.userId).select('-password');
    if (!user) {
      return res.status(401).json({ ok: false, message: 'User not found. Please login again.' });
    }

    if (!user.isActive) {
      return res.status(401).json({ ok: false, message: 'Account is disabled.' });
    }

    req.user = user;
    req.userId = user._id;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ ok: false, message: 'Session expired. Please login again.', expired: true });
    }
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ ok: false, message: 'Invalid token. Please login again.' });
    }
    console.error('[Auth] Token verification error:', error);
    return res.status(401).json({ ok: false, message: 'Authentication failed.' });
  }
}

// ── Generate JWT Token ─────────────────────────────────────────────────────────
function generateToken(userId, email) {
  return jwt.sign(
    { userId, email },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

// ── Optional auth (doesn't fail if no token) ──────────────────────────────────
async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.userId).select('-password');
      if (user && user.isActive) {
        req.user = user;
        req.userId = user._id;
      }
    }
  } catch {
    // Ignore auth errors in optional auth
  }
  next();
}

module.exports = { authenticate, generateToken, optionalAuth };
