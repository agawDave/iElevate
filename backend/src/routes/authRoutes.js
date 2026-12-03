const express = require('express');
const { body } = require('express-validator');
const rateLimit = require('express-rate-limit');
const { register, login, refresh } = require('../controllers/authController');
const { getInvite } = require('../controllers/specialistAccountController');
const validate = require('../middleware/validate');

const router = express.Router();

router.post(
  '/register',
  [
    body('fullName').trim().notEmpty().withMessage('Full name is required'),
    body('email').isEmail().withMessage('Valid email is required'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  ],
  validate,
  register
);

// Failed sign-ins per computer, so passwords (above all the admin's) can't be guessed by trying many.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  message: { success: false, message: 'Too many failed sign-ins. Please wait 15 minutes and try again.' },
});

router.post(
  '/login',
  loginLimiter,
  [
    // An email address, or the built-in admin username (ADMIN_USERNAME)
    body('email')
      .trim()
      .if((value) => !process.env.ADMIN_USERNAME || value !== process.env.ADMIN_USERNAME)
      .isEmail()
      .withMessage('Valid email is required'),
    body('password').notEmpty().withMessage('Password is required'),
  ],
  validate,
  login
);

router.post('/refresh', refresh);
// What the sign-up page shows for a specialist's invite link.
router.get('/invite/:token', getInvite);

// OAuth (Google) routes are mounted separately via passport in server.js

module.exports = router;
