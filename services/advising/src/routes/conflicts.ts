/**
 * Conflicts Routes
 * Check for scheduling conflicts
 */

import { Hono } from "hono";
import { getUser, checkPermission } from "@aah/auth";
import { successResponse, ForbiddenError } from "@aah/api-utils";
import { assertCanAccessStudentAdvising } from "../middleware/studentAccess";

const routes = new Hono();

/**
 * GET /api/advising/conflicts/:studentId
 * Get scheduling conflicts for a student
 */
routes.get("/conflicts/:studentId", async (c) => {
  const studentId = c.req.param("studentId");
  const currentUser = getUser(c);
  const correlationId = c.get("correlationId") as string | undefined;

  try {
    checkPermission(c, "advising:read");
  } catch {
    throw new ForbiddenError("You do not have permission to view conflicts");
  }

  assertCanAccessStudentAdvising(currentUser, studentId);

  // Mock response (fetch from database in production)
  return c.json(
    successResponse(
      {
        studentId,
        conflicts: [],
        hasConflicts: false,
      },
      correlationId,
    ),
  );
});

export default routes;
