const Permission = require('../models/Permission');
const Role = require('../models/Role');
const User = require('../models/User');
const logger = require('./logger');
const { config } = require('./environment');
const {
  PERMISSION_DEFINITIONS,
  ROLE_PERMISSIONS,
  ROLE_LABELS,
  ROLES,
  USER_STATUS,
} = require('./constants');
const { clearPermissionCache } = require('../middleware/permission.middleware');

async function seedRolesAndPermissions() {
  const permissionOps = PERMISSION_DEFINITIONS.map((permission) => ({
    updateOne: {
      filter: { key: permission.key },
      update: {
        $set: {
          key: permission.key,
          module: permission.module,
          description: permission.description,
          isActive: true,
        },
      },
      upsert: true,
    },
  }));
  if (permissionOps.length) await Permission.bulkWrite(permissionOps, { ordered: false });

  const roleOps = Object.entries(ROLE_PERMISSIONS).map(([name, permissions]) => ({
    updateOne: {
      filter: { name },
      update: {
        $set: {
          name,
          label: ROLE_LABELS[name] || name,
          permissions,
          isSystem: true,
          isActive: true,
        },
      },
      upsert: true,
    },
  }));
  if (roleOps.length) await Role.bulkWrite(roleOps, { ordered: false });

  clearPermissionCache();
  logger.info('Roles and permissions seeded', {
    permissions: permissionOps.length,
    roles: roleOps.length,
  });
}

async function ensureSuperAdmin() {
  const { email, password, firstName, lastName } = config.superAdmin;
  if (!email || !password) {
    logger.info('Super admin bootstrap skipped (SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD not set)');
    return null;
  }
  if (password.length < 8) {
    logger.warn('Super admin bootstrap skipped: SUPER_ADMIN_PASSWORD must be at least 8 characters');
    return null;
  }

  const existing = await User.findOne({ email: email.toLowerCase(), role: ROLES.SUPER_ADMIN });
  if (existing) return existing;

  const anySuperAdmin = await User.findOne({ role: ROLES.SUPER_ADMIN, isDeleted: false }).select('_id').lean();
  if (anySuperAdmin) return null;

  const user = await User.create({
    organization: null,
    firstName,
    lastName,
    email: email.toLowerCase(),
    password,
    role: ROLES.SUPER_ADMIN,
    designation: 'System Administrator',
    status: USER_STATUS.ACTIVE,
    isEmailVerified: true,
    dateOfJoining: new Date(),
  });
  logger.info('Super admin account created', { email: email.toLowerCase() });
  return user;
}

async function seedDatabase() {
  await seedRolesAndPermissions();
  await ensureSuperAdmin();
}

module.exports = { seedRolesAndPermissions, ensureSuperAdmin, seedDatabase };
