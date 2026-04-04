// ── Data fetchers ────────────────────────────────────────────────

async function fetchCourse(courseId: string): Promise<{
  id: string;
  name: string;
  seatsAvailable: number;
  credits: number;
}> {
  if (!courseId) throw new Error("Course ID required");
  if (courseId === "CANCELLED") throw new Error("Course has been cancelled");
  return { id: courseId, name: "CPSC 410", seatsAvailable: 3, credits: 3 };
}

async function fetchStudent(studentId: string): Promise<{
  id: string;
  name: string;
  email: string;
  standing: string;
  completedCourses: string[];
}> {
  if (!studentId) throw new Error("Student ID required");
  if (studentId === "SUSPENDED") throw new Error("Student account suspended");
  return {
    id: studentId,
    name: "Alice Chen",
    email: "alice@student.ubc.ca",
    standing: "good",
    completedCourses: ["CPSC 210", "CPSC 221"],
  };
}

async function checkPrerequisites(
  studentId: string,
  courseId: string,
): Promise<{ eligible: boolean; missing: string[] }> {
  if (!studentId || !courseId)
    throw new Error("Student ID and Course ID required");
  return { eligible: true, missing: [] };
}

async function registerForCourse(
  studentId: string,
  courseId: string,
): Promise<{ confirmationId: string }> {
  if (!studentId || !courseId) throw new Error("Registration fields required");
  return { confirmationId: `reg_${studentId}_${courseId}` };
}

async function addToWaitlist(
  studentId: string,
  courseId: string,
): Promise<{ position: number }> {
  if (!studentId || !courseId) throw new Error("Waitlist fields required");
  return { position: 4 };
}

async function emailConfirmation(
  email: string,
  courseId: string,
  confirmationId: string,
): Promise<void> {
  if (!email.includes("@")) throw new Error("Invalid email address");
  console.log(
    `Confirmation sent to ${email}: enrolled in ${courseId} (${confirmationId})`,
  );
}

// ── Helper: verify student is eligible ───────────────────────────

async function verifyEligibility(
  studentId: string,
  courseId: string,
): Promise<boolean> {
  let student;
  try {
    student = await fetchStudent(studentId);
  } catch {
    return false;
  }

  const course = await fetchCourse(courseId);

  if (course.seatsAvailable === 0) return false;

  let prereqs;
  try {
    prereqs = await checkPrerequisites(studentId, courseId);
  } catch {
    return false;
  }

  return student.standing === "good" && prereqs.eligible;
}

// ── Main registration flow ────────────────────────────────────────

async function submitRegistration(
  studentId: string,
  courseId: string,
): Promise<void> {
  let eligible;
  try {
    eligible = await verifyEligibility(studentId, courseId);
  } catch (e) {
    console.error("Eligibility check failed:", e);
    return;
  }

  if (!eligible) {
    console.log("Student is not eligible to register");
    return;
  }

  let registration;
  try {
    const course = await fetchCourse(courseId);
    if (course.seatsAvailable === 0) {
      addToWaitlist(studentId, courseId).then((result) =>
        console.log(`Added to waitlist at position ${result.position}`),
      );
      return;
    }
    registration = await registerForCourse(studentId, courseId);
  } catch (e) {
    console.error("Registration failed:", e);
    return;
  }

  try {
    const student = await fetchStudent(studentId);
    await emailConfirmation(
      student.email,
      courseId,
      registration.confirmationId,
    );
  } catch (e) {
    console.error("Failed to send confirmation:", e);
  }
}

// ── Entry point ───────────────────────────────────────────────────

async function main() {
  try {
    await submitRegistration("21938472", "CPSC410");
  } catch (e) {
    console.error("Registration error:", e);
  }

  submitRegistration("83621094", "CPSC415");
}

main();
