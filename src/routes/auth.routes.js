const express = require('express');
const controller = require('../controllers/auth.controller');
const { authenticate, optionalAuthenticate } = require('../middleware/auth.middleware');
const { authLimiter } = require('../middleware/rateLimit.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  registerValidator,
  loginValidator,
  logoutValidator,
  refreshTokenValidator,
  forgotPasswordValidator,
  resetPasswordValidator,
  changePasswordValidator,
  verifyEmailValidator,
} = require('../validators/auth.validator');

const router = express.Router();

router.post('/register', authLimiter, validate(registerValidator), controller.register);
router.post('/login', authLimiter, validate(loginValidator), controller.login);
router.post('/logout', optionalAuthenticate, validate(logoutValidator), controller.logout);
router.post('/refresh-token', validate(refreshTokenValidator), controller.refreshToken);
router.post('/forgot-password', authLimiter, validate(forgotPasswordValidator), controller.forgotPassword);
router.post('/reset-password', authLimiter, validate(resetPasswordValidator), controller.resetPassword);
router.post('/change-password', authenticate, validate(changePasswordValidator), controller.changePassword);
router.post('/verify-email', validate(verifyEmailValidator), controller.verifyEmail);
router.post('/resend-verification', authenticate, controller.resendVerification);
router.get('/me', authenticate, controller.me);

module.exports = router;
