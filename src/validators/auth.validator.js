const { body } = require('express-validator');

const passwordRule = (field = 'password') =>
  body(field)
    .isString()
    .withMessage('Password is required')
    .isLength({ min: 8, max: 128 })
    .withMessage('Password must be between 8 and 128 characters')
    .matches(/[A-Za-z]/)
    .withMessage('Password must contain at least one letter')
    .matches(/[0-9]/)
    .withMessage('Password must contain at least one number');

const registerValidator = [
  body('firstName').isString().trim().isLength({ min: 1, max: 80 }).withMessage('First name is required'),
  body('lastName').isString().trim().isLength({ min: 1, max: 80 }).withMessage('Last name is required'),
  body('email').isEmail().withMessage('Valid email is required').normalizeEmail(),
  passwordRule('password'),
  body('organizationName').optional({ values: 'falsy' }).isString().trim().isLength({ min: 2, max: 150 }),
  body('organizationId').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid organizationId'),
  body('organizationSlug').optional({ values: 'falsy' }).isString().trim().isLength({ min: 2, max: 100 }),
  body('phone').optional({ values: 'falsy' }).isString().trim().isLength({ max: 30 }),
  body('designation').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
];

const loginValidator = [
  body('email').isEmail().withMessage('Valid email is required').normalizeEmail(),
  body('password').isString().withMessage('Password is required').notEmpty(),
  body('organizationId').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid organizationId'),
  body('organizationSlug').optional({ values: 'falsy' }).isString().trim(),
];

const logoutValidator = [body('refreshToken').optional({ values: 'falsy' }).isString()];

const refreshTokenValidator = [body('refreshToken').optional({ values: 'falsy' }).isString()];

const forgotPasswordValidator = [
  body('email').isEmail().withMessage('Valid email is required').normalizeEmail(),
  body('organizationId').optional({ values: 'falsy' }).isMongoId(),
  body('organizationSlug').optional({ values: 'falsy' }).isString().trim(),
];

const resetPasswordValidator = [
  body('token').isString().trim().notEmpty().withMessage('Reset token is required'),
  passwordRule('password'),
];

const changePasswordValidator = [
  body('currentPassword').isString().notEmpty().withMessage('Current password is required'),
  passwordRule('newPassword'),
];

const verifyEmailValidator = [body('token').isString().trim().notEmpty().withMessage('Verification token is required')];

module.exports = {
  registerValidator,
  loginValidator,
  logoutValidator,
  refreshTokenValidator,
  forgotPasswordValidator,
  resetPasswordValidator,
  changePasswordValidator,
  verifyEmailValidator,
  passwordRule,
};
