function buildContext(req) {
  const user = req.user || null;
  const organizationId =
    req.organizationId ||
    (user && user.organization ? String(user.organization) : null) ||
    null;

  return {
    user,
    organizationId,
    ip: req.ip || (req.socket && req.socket.remoteAddress) || '',
    userAgent: req.headers ? req.headers['user-agent'] || '' : '',
    method: req.method || '',
    path: req.originalUrl || '',
    requestId: req.requestId || '',
  };
}

function buildAnonymousContext(req) {
  return {
    user: null,
    organizationId: null,
    ip: req.ip || (req.socket && req.socket.remoteAddress) || '',
    userAgent: req.headers ? req.headers['user-agent'] || '' : '',
    method: req.method || '',
    path: req.originalUrl || '',
    requestId: req.requestId || '',
  };
}

module.exports = { buildContext, buildAnonymousContext };
