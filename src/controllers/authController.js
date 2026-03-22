import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../config/secrets.js';

const JWT_SECRET = getJwtSecret();

const USERS = [
  {
    id: '1',
    username: 'admin',
    password: bcrypt.hashSync('admin123', 10),
    role: 'admin'
  },
  {
    id: '2',
    username: 'viewer',
    password: bcrypt.hashSync('viewer123', 10),
    role: 'viewer'
  }
];

function login(req, res) {
  const { username, password } = req.body || {};
  const user = USERS.find((u) => u.username === username);

  if (!user || !bcrypt.compareSync(password || '', user.password)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const token = jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
  );

  return res.json({ token, role: user.role, username: user.username });
}

function me(req, res) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'Not authenticated' });

  try {
    const user = jwt.verify(header.split(' ')[1], JWT_SECRET);
    return res.json({ username: user.username, role: user.role });
  } catch (err) {
    return res.status(403).json({ error: 'Invalid token' });
  }
}

export { login, me };
