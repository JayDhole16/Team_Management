import { fetchCurrentSession } from '../api/sessions';
import { fetchWorkday } from '../api/workday';
import { logoutWarning } from './workday';

/**
 * The employee's Log out question, read fresh when they press it (decided 2026-12-11: logging
 * out while working starts a break). If the server cannot be reached, the plain warning.
 */
export async function employeeLogoutWarning(): Promise<string> {
  try {
    const [current, workday] = await Promise.all([fetchCurrentSession(), fetchWorkday()]);
    return logoutWarning(workday, current.session !== null);
  } catch {
    return logoutWarning(null, false);
  }
}
