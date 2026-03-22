import jwt from 'jsonwebtoken';
import { QUERY_ROLES } from '../constants/logConstants.js';
import { getJwtSecret } from '../config/secrets.js';

const SECRET = getJwtSecret();
const JWT_SECRET = SECRET;

if (process.env.NODE_ENV === 'production' && SECRET === 'changeme') {
  console.warn('[Auth] WARNING: Set JWT_SECRET in production.');
}

function verifyToken(req, res, next) {
  const header = req.headers.authorization;
  if (!header) {
    return res.status(401).json({ error: 'Authentication required', code: 'NO_TOKEN' });
  }

  const parts = header.split(' ');
  const token = parts.length === 2 ? parts[1] : null;
  if (!token) {
    return res.status(401).json({ error: 'Invalid Authorization header', code: 'BAD_HEADER' });
  }

  try {
    req.user = jwt.verify(token, SECRET);
    return next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid or expired token', code: 'TOKEN_INVALID' });
  }
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) {
      return res.status(403).json({ error: 'Insufficient permissions', code: 'FORBIDDEN' });
    }
    return next();
  };
}

function requireAnyRole(allowed = QUERY_ROLES) {
  const set = new Set(allowed);
  return (req, res, next) => {
    if (!req.user || !set.has(req.user.role)) {
      return res.status(403).json({
        error: 'Query interface requires admin or viewer role',
        code: 'QUERY_FORBIDDEN'
      });
    }
    return next();
  };
}

function optionalAuth(req, res, next) {
  const header = req.headers.authorization;
  if (header) {
    const parts = header.split(' ');
    const token = parts.length === 2 ? parts[1] : null;
    if (token) {
      try {
        req.user = jwt.verify(token, SECRET);
      } catch (err) {
        console.error('[Auth] Error verifying token:', err);
      }
    }
  }
  return next();
}

export { verifyToken, requireRole, requireAnyRole, optionalAuth, JWT_SECRET };
