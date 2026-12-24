const { ROLES } = require('../config/constants');

const ADMIN_ROLES = [ROLES.SUPER_ADMIN, ROLES.ORG_ADMIN, ROLES.HR_MANAGER];

const idOf = (value) => {
  if (!value) return null;
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};

const isAdmin = (user) => Boolean(user && ADMIN_ROLES.includes(user.role));
const isSuperAdmin = (user) => Boolean(user && user.role === ROLES.SUPER_ADMIN);

const isProjectManagerOf = (user, project) => Boolean(project && idOf(project.manager) === String(user._id));

const isProjectMemberOf = (user, project) => {
  if (!project || !Array.isArray(project.members)) return false;
  return project.members.some((member) => idOf(member) === String(user._id));
};

const isDepartmentManagerOf = (user, departmentId) =>
  Boolean(
    user &&
      user.role === ROLES.DEPARTMENT_MANAGER &&
      user.department &&
      departmentId &&
      String(user.department) === idOf(departmentId)
  );

function canAccessProject(user, project) {
  if (!project) return false;
  if (isAdmin(user)) return true;
  if (String(project.createdBy || '') === String(user._id)) return true;
  if (isProjectManagerOf(user, project)) return true;
  if (isProjectMemberOf(user, project)) return true;
  if (
    user.role === ROLES.DEPARTMENT_MANAGER &&
    user.department &&
    String(project.department ? idOf(project.department) : '') === String(user.department)
  ) {
    return true;
  }
  return false;
}

function canManageProject(user, project) {
  if (!project) return false;
  if (isAdmin(user)) return true;
  if (isProjectManagerOf(user, project)) return true;
  if (
    user.role === ROLES.DEPARTMENT_MANAGER &&
    user.department &&
    String(project.department ? idOf(project.department) : '') === String(user.department)
  ) {
    return true;
  }
  return false;
}

function projectVisibilityFilter(user) {
  if (isAdmin(user)) return {};
  const clauses = [{ manager: user._id }, { members: user._id }, { createdBy: user._id }];
  if (user.role === ROLES.DEPARTMENT_MANAGER && user.department) {
    clauses.push({ department: user.department });
  }
  return { $or: clauses };
}

function canManageTask(user, task, project) {
  if (!task) return false;
  if (isAdmin(user)) return true;
  if (project && canManageProject(user, project)) return true;
  if (user.role === ROLES.TEAM_LEADER && project && (isProjectManagerOf(user, project) || isProjectMemberOf(user, project))) {
    return true;
  }
  if (user.role === ROLES.DEPARTMENT_MANAGER) {
    const taskDept = idOf(task.department);
    const projectDept = project ? idOf(project.department) : null;
    if (user.department && (taskDept === String(user.department) || projectDept === String(user.department))) {
      return true;
    }
  }
  return false;
}

function canAccessTask(user, task, project) {
  if (!task) return false;
  if (canManageTask(user, task, project)) return true;
  if (idOf(task.assignee) === String(user._id)) return true;
  if (idOf(task.reporter) === String(user._id)) return true;
  if (idOf(task.createdBy) === String(user._id)) return true;
  return false;
}

/**
 * Builds the visibility filter for tasks. Returns a query fragment or null when
 * no project lookup is needed for admin users.
 */
async function taskVisibilityFilter(user, Project) {
  if (isAdmin(user)) return {};
  const or = [{ assignee: user._id }, { reporter: user._id }, { createdBy: user._id }];

  if (user.role === ROLES.PROJECT_MANAGER || user.role === ROLES.TEAM_LEADER || user.role === ROLES.DEPARTMENT_MANAGER) {
    const projectClauses = [{ manager: user._id }, { members: user._id }, { createdBy: user._id }];
    if (user.role === ROLES.DEPARTMENT_MANAGER && user.department) {
      projectClauses.push({ department: user.department });
    }
    // eslint-disable-next-line no-await-in-loop
    const projects = await Project.find({ isDeleted: false, $or: projectClauses }).select('_id').lean();
    const projectIds = projects.map((project) => project._id);
    if (projectIds.length) or.push({ project: { $in: projectIds } });
    if (user.role === ROLES.DEPARTMENT_MANAGER && user.department) {
      or.push({ department: user.department });
    }
  }

  return { $or: or };
}

module.exports = {
  ADMIN_ROLES,
  idOf,
  isAdmin,
  isSuperAdmin,
  isProjectManagerOf,
  isProjectMemberOf,
  isDepartmentManagerOf,
  canAccessProject,
  canManageProject,
  projectVisibilityFilter,
  canManageTask,
  canAccessTask,
  taskVisibilityFilter,
};
