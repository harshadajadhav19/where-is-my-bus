import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { dataStore, UserEntity } from '../db/store';

const JWT_SECRET = process.env.JWT_SECRET || 'sgi_bus_jwt_secret_key_2026_super_secure';

export interface AuthenticatedRequest extends Request {
  user?: UserEntity;
}

export function generateToken(user: UserEntity): string {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      full_name: user.full_name
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Authentication required. No token provided.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { id: number; role: string };
    const user = dataStore.users.find(u => u.id === decoded.id && u.is_active);

    if (!user) {
      return res.status(401).json({ success: false, message: 'User session invalid or deactivated.' });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Invalid or expired authentication token.' });
  }
}

export function requireRole(...allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: Access requires role [${allowedRoles.join(', ')}]. Current role is [${req.user.role}].`
      });
    }

    next();
  };
}
