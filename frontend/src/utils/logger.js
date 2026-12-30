import axios from 'axios';
import API_BASE from '../config/api';
import { getCurrentUser } from './auth';

/**
 * Logs an allowlisted client UI event (e.g., EXPORT_PDF, EXPORT_CSV) to the backend.
 * Actor identity is derived strictly from the authenticated server session.
 */
export const logSystemAction = async (action, description) => {
  try {
    if (!getCurrentUser()) return;
    await axios.post(`${API_BASE}/logs.php`, {
      action,
      description,
    });
  } catch {
    // Non-fatal client logging error
  }
};
