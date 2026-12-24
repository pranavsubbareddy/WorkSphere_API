const { config } = require('../config/environment');
const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext, buildAnonymousContext } = require('../utils/requestContext');
const authService = require('../services/auth.service');

function cookieOptions(maxAge) {
  return {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    path: '/',
    ...(maxAge ? { maxAge } : {}),
  };
}

function setAuthCookies(res, tokens) {
  if (tokens.accessToken) {
    res.cookie(config.cookie.accessCookieName, tokens.accessToken, cookieOptions(config.jwt.accessExpiryMs));
  }
  if (tokens.refreshToken) {
    const maxAge = tokens.refreshExpiresAt
      ? Math.max(0, new Date(tokens.refreshExpiresAt).getTime() - Date.now())
      : config.jwt.refreshExpiryDays * 24 * 60 * 60 * 1000;
    res.cookie(config.cookie.refreshCookieName, tokens.refreshToken, cookieOptions(maxAge));
  }
}

function clearAuthCookies(res) {
  res.clearCookie(config.cookie.accessCookieName, cookieOptions());
  res.clearCookie(config.cookie.refreshCookieName, cookieOptions());
}

function tokenResponse(result) {
  const { refreshTokenHash, ...safe } = result;
  return safe;
}

const register = asyncHandler(async (req, res) => {
  const meta = { ip: req.ip, userAgent: req.headers['user-agent'] || '' };
  const result = await authService.register(req.body, meta);
  setAuthCookies(res, result);
  return ApiResponse.created(res, tokenResponse(result), 'Registration successful');
});

const login = asyncHandler(async (req, res) => {
  const meta = { ip: req.ip, userAgent: req.headers['user-agent'] || '' };
  const result = await authService.login(req.body, meta);
  setAuthCookies(res, result);
  return ApiResponse.ok(res, tokenResponse(result), 'Login successful');
});

const logout = asyncHandler(async (req, res) => {
  const token = (req.body && req.body.refreshToken) || (req.cookies && req.cookies[config.cookie.refreshCookieName]) || null;
  const ctx = req.user ? buildContext(req) : buildAnonymousContext(req);
  const result = await authService.logout(token, ctx);
  clearAuthCookies(res);
  return ApiResponse.ok(res, result, 'Logout successful');
});

const refreshToken = asyncHandler(async (req, res) => {
  const token = (req.body && req.body.refreshToken) || (req.cookies && req.cookies[config.cookie.refreshCookieName]) || null;
  const meta = { ip: req.ip, userAgent: req.headers['user-agent'] || '' };
  const result = await authService.refreshToken(token, meta);
  setAuthCookies(res, result);
  return ApiResponse.ok(res, tokenResponse(result), 'Token refreshed successfully');
});

const forgotPassword = asyncHandler(async (req, res) => {
  const result = await authService.forgotPassword(req.body, {
    ip: req.ip,
    userAgent: req.headers['user-agent'] || '',
  });
  return ApiResponse.ok(res, result, result.message);
});

const resetPassword = asyncHandler(async (req, res) => {
  const result = await authService.resetPassword(req.body, {
    ip: req.ip,
    userAgent: req.headers['user-agent'] || '',
  });
  clearAuthCookies(res);
  return ApiResponse.ok(res, result, result.message);
});

const changePassword = asyncHandler(async (req, res) => {
  const ctx = buildContext(req);
  const result = await authService.changePassword(req.user._id, req.body, ctx);
  clearAuthCookies(res);
  return ApiResponse.ok(res, result, result.message);
});

const verifyEmail = asyncHandler(async (req, res) => {
  const result = await authService.verifyEmail(req.body, {
    ip: req.ip,
    userAgent: req.headers['user-agent'] || '',
  });
  return ApiResponse.ok(res, result, result.message);
});

const resendVerification = asyncHandler(async (req, res) => {
  const ctx = buildContext(req);
  const result = await authService.resendVerification(req.user._id, ctx);
  return ApiResponse.ok(res, result, result.message);
});

const me = asyncHandler(async (req, res) => {
  const result = await authService.getMe(req.user);
  return ApiResponse.ok(res, result, 'Current user fetched successfully');
});

module.exports = {
  register,
  login,
  logout,
  refreshToken,
  forgotPassword,
  resetPassword,
  changePassword,
  verifyEmail,
  resendVerification,
  me,
};
