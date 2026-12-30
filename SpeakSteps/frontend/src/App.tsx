import { useCallback, useEffect, useState } from 'react';
import { AccessibilityPanel } from './accessibility/AccessibilityPanel.tsx';
import { LessonPlannerPage } from './lesson/LessonPlannerPage.tsx';
import { StaffLayout, type StaffRoute } from './components/StaffLayout.tsx';
import { apiFetch } from './lib/api.ts';
import { clearStudentSession, loadStudentSession, saveStudentSession } from './lib/studentSession.ts';
import { AccessSelectionPage } from './pages/AccessSelectionPage.tsx';
import { AdminDashboardPage } from './pages/AdminDashboardPage.tsx';
import { ClassManagementPage } from './pages/ClassManagementPage.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { PronunciationContentPage } from './pages/PronunciationContentPage.tsx';
import { RolePermissionsPage } from './pages/RolePermissionsPage.tsx';
import {
  LearningActivitiesPage,
  StaffSettingsPage,
} from './pages/StaffExtrasPages.tsx';
import { StudentProgressDashboardPage } from './pages/StudentProgressDashboardPage.tsx';
import { StaffLoginPage } from './pages/StaffLoginPage.tsx';
import { StudentDashboardPage } from './pages/StudentDashboardPage.tsx';
import { StudentFormPage } from './pages/StudentFormPage.tsx';
import { StudentManagementPage } from './pages/StudentManagementPage.tsx';
import { StudentPinLoginPage } from './pages/StudentPinLoginPage.tsx';
import { StudentProfilePage } from './pages/StudentProfilePage.tsx';
import { StudentProfileSelectionPage } from './pages/StudentProfileSelectionPage.tsx';
import { TeacherDashboardPage } from './pages/TeacherDashboardPage.tsx';
import { TeacherManagementPage } from './pages/TeacherManagementPage.tsx';
import { TeacherSignUpPage } from './pages/TeacherSignUpPage.tsx';
import { UserManagementPage } from './pages/UserManagementPage.tsx';
import type {
  ActivityLogEntry,
  AuthSession,
  Classroom,
  LearningActivity,
  PermissionRow,
  PracticeAttempt,
  StaffUser,
  StudentDirectoryEntry,
  StudentProfile,
} from './types.ts';

type PublicView =
  | 'landing'
  | 'access'
  | 'staff-login'
  | 'teacher-signup'
  | 'student-select'
  | 'student-pin';

interface WorkspaceData {
  currentUser: StaffUser;
  staffUsers: StaffUser[];
  classes: Classroom[];
  allClasses: Classroom[];
  students: StudentProfile[];
  activities: LearningActivity[];
  attempts: PracticeAttempt[];
  activityLogs: ActivityLogEntry[];
  permissions: PermissionRow[];
  settings: {
    institutionName: string;
    teacherInviteCode: string;
  };
}

export default function App() {
  const [publicView, setPublicView] = useState<PublicView>('landing');
  const [session, setSession] = useState<AuthSession | null>(loadStudentSession);
  const [selectedDirectoryStudent, setSelectedDirectoryStudent] =
    useState<StudentDirectoryEntry | null>(null);

  const [staffRoute, setStaffRoute] = useState<StaffRoute>('admin-dashboard');
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentProfile | null>(null);
  const [viewingStudent, setViewingStudent] = useState<StudentProfile | null>(null);
  const [progressStudentId, setProgressStudentId] = useState<string | null>(null);

  const refreshWorkspace = useCallback(async (tokenToUse?: string) => {
    const activeToken = tokenToUse || session?.token;
    if (!activeToken) return;
    setLoadingWorkspace(true);
    try {
      const data = await apiFetch<WorkspaceData>('/api/staff/workspace', {}, activeToken);
      setWorkspace(data);
    } finally {
      setLoadingWorkspace(false);
    }
  }, [session?.token]);

  useEffect(() => {
    if (session && (session.role === 'Administrator' || session.role === 'Teacher')) {
      void refreshWorkspace(session.token);
    }
  }, [session, refreshWorkspace]);

  const handleStaffAuthenticated = (newSession: AuthSession) => {
    setSession(newSession);
    setStaffRoute(
      newSession.role === 'Administrator' ? 'admin-dashboard' : 'teacher-dashboard',
    );
  };

  const handleStudentAuthenticated = (newSession: AuthSession) => {
    saveStudentSession(newSession);
    setSession(newSession);
  };

  const handleLogout = useCallback(() => {
    clearStudentSession();
    setSession(null);
    setWorkspace(null);
    setEditingStudent(null);
    setViewingStudent(null);
    setProgressStudentId(null);
    setSelectedDirectoryStudent(null);
    setPublicView('access');
  }, []);

  // --- Authenticated Student Portal ---
  if (session?.role === 'Student' && session.studentProfile) {
    return (
      <StudentDashboardPage
        token={session.token}
        initialStudent={session.studentProfile}
        onLogout={handleLogout}
      />
    );
  }

  // --- Authenticated Admin / Teacher Portal ---
  if (session && (session.role === 'Administrator' || session.role === 'Teacher')) {
    if (!workspace) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-surface text-on-surface">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl px-8 py-6 shadow-sm font-headline font-bold text-lg">
            Loading SpeakSteps workspace...
          </div>
        </div>
      );
    }

    if (staffRoute === 'staff-student-form') {
      return (
        <StudentFormPage
          token={session.token}
          student={editingStudent}
          classes={workspace.allClasses}
          onBack={() => {
            setEditingStudent(null);
            setStaffRoute('staff-students');
          }}
          onSaved={async () => {
            await refreshWorkspace(session.token);
          }}
        />
      );
    }

    if (staffRoute === 'staff-student-profile' && viewingStudent) {
      return (
        <StudentProfilePage
          token={session.token}
          student={viewingStudent}
          classes={workspace.allClasses}
          onBack={() => {
            setViewingStudent(null);
            setStaffRoute('staff-students');
          }}
          onResetPin={() => {
            setEditingStudent(viewingStudent);
            setStaffRoute('staff-student-form');
          }}
          onViewProgress={() => {
            setProgressStudentId(viewingStudent.id);
            setViewingStudent(null);
            setStaffRoute('teacher-progress');
          }}
          onSaved={async (updated) => {
            setViewingStudent(updated);
            await refreshWorkspace(session.token);
          }}
        />
      );
    }

    const headerMeta: Record<StaffRoute, { title: string; subtitle: string }> = {
      'admin-dashboard': {
        title: `Welcome back, ${workspace.currentUser.name}`,
        subtitle: 'PPDK USM System Administrator · Overview',
      },
      'admin-users': {
        title: 'User Management',
        subtitle: 'Manage Administrator and Teacher system accounts and roles',
      },
      'admin-teachers': {
        title: 'Teacher Management',
        subtitle: 'Approve pending teacher registrations, assign classes, and manage accounts',
      },
      'staff-students': {
        title: 'Student Management',
        subtitle:
          session.role === 'Administrator'
            ? 'Administrators manage all student profiles and accessibility preferences'
            : 'Manage students within your assigned classes',
      },
      'staff-student-form': {
        title: 'Add / Edit Student Profile',
        subtitle: 'Configure student profile and learner accessibility preferences',
      },
      'staff-student-profile': {
        title: 'Student Profile',
        subtitle: 'Review learner progress, guardian details, and teacher notes',
      },
      'staff-classes': {
        title: 'Class Management',
        subtitle: 'Create classrooms, assign teachers, and manage student membership',
      },
      'admin-roles': {
        title: 'Role & Permissions',
        subtitle: 'Configure role-based access control across Administrator, Teacher, and Student roles',
      },
      'teacher-dashboard': {
        title: `Welcome back, ${workspace.currentUser.name}`,
        subtitle:
          workspace.classes.length > 0
            ? `Assigned Classes: ${workspace.classes.map((c) => c.name).join(', ')}`
            : 'Assigned Classes: None',
      },
      'teacher-activities': {
        title: 'Learning Activities',
        subtitle: 'Manage English pronunciation words and articulation guidance',
      },
      'teacher-pronunciation': {
        title: 'Pronunciation Content',
        subtitle: 'Create lessons with reference audio and mouth & tongue guidance, then publish them',
      },
      'teacher-progress': {
        title: 'Student Progress',
        subtitle: '',
      },
      'teacher-lessons': {
        title: 'Lesson Plans',
        subtitle: 'Build lesson plans from pronunciation activities and assign them to students or classes',
      },
      'staff-accessibility': {
        title: 'Accessibility',
        subtitle: 'Adjust text size, contrast, animation and sound for a student or this device',
      },
      'staff-settings': {
        title: 'Settings',
        subtitle: 'Manage your profile and SpeakSteps portal configuration',
      },
    };

    const meta = headerMeta[staffRoute];

    return (
      <StaffLayout
        role={session.role}
        userName={workspace.currentUser.name}
        activeRoute={staffRoute}
        title={meta.title}
        subtitle={meta.subtitle}
        onNavigate={(r) => setStaffRoute(r)}
        onNavigateLanding={() => {
          setSession(null);
          setWorkspace(null);
          setPublicView('landing');
        }}
        onLogout={handleLogout}
      >
        {staffRoute === 'admin-dashboard' && session.role === 'Administrator' ? (
          <AdminDashboardPage
            staffUsers={workspace.staffUsers}
            students={workspace.students}
            classes={workspace.allClasses}
            activityLogs={workspace.activityLogs}
            onNavigate={(r) => setStaffRoute(r)}
            onOpenNewStudent={() => {
              setEditingStudent(null);
              setStaffRoute('staff-student-form');
            }}
          />
        ) : null}

        {staffRoute === 'admin-users' && session.role === 'Administrator' ? (
          <UserManagementPage
            token={session.token}
            currentUserId={workspace.currentUser.id}
            staffUsers={workspace.staffUsers}
            onRefresh={() => refreshWorkspace(session.token)}
          />
        ) : null}

        {staffRoute === 'admin-teachers' && session.role === 'Administrator' ? (
          <TeacherManagementPage
            token={session.token}
            staffUsers={workspace.staffUsers}
            classes={workspace.allClasses}
            onRefresh={() => refreshWorkspace(session.token)}
          />
        ) : null}

        {staffRoute === 'staff-students' ? (
          <StudentManagementPage
            token={session.token}
            role={session.role}
            students={workspace.students}
            classes={workspace.allClasses}
            onAddStudent={() => {
              setEditingStudent(null);
              setStaffRoute('staff-student-form');
            }}
            onEditStudent={(stu) => {
              setEditingStudent(stu);
              setStaffRoute('staff-student-form');
            }}
            onViewProfile={(stu) => {
              setViewingStudent(stu);
              setStaffRoute('staff-student-profile');
            }}
            onRefresh={() => refreshWorkspace(session.token)}
          />
        ) : null}

        {staffRoute === 'staff-classes' ? (
          <ClassManagementPage
            token={session.token}
            role={session.role}
            classes={workspace.classes}
            staffUsers={workspace.staffUsers}
            students={workspace.students}
            onRefresh={() => refreshWorkspace(session.token)}
          />
        ) : null}

        {staffRoute === 'admin-roles' && session.role === 'Administrator' ? (
          <RolePermissionsPage
            token={session.token}
            permissions={workspace.permissions}
            onRefresh={() => refreshWorkspace(session.token)}
          />
        ) : null}

        {staffRoute === 'teacher-dashboard' ? (
          <TeacherDashboardPage
            students={workspace.students}
            classes={workspace.classes}
            activities={workspace.activities}
            onNavigate={(r) => setStaffRoute(r)}
            onAddStudent={() => {
              setEditingStudent(null);
              setStaffRoute('staff-student-form');
            }}
            onViewStudent={(stu) => {
              setViewingStudent(stu);
              setStaffRoute('staff-student-profile');
            }}
          />
        ) : null}

        {staffRoute === 'teacher-activities' ? (
          <LearningActivitiesPage />
        ) : null}

        {staffRoute === 'teacher-pronunciation' && session.role === 'Teacher' ? (
          <PronunciationContentPage token={session.token} classes={workspace.classes} />
        ) : null}

        {staffRoute === 'teacher-progress' ? (
          <StudentProgressDashboardPage
            token={session.token}
            students={workspace.students}
            initialSelectedStudentId={progressStudentId}
            onViewStudentProfile={(stu) => {
              setProgressStudentId(stu.id);
              setViewingStudent(stu);
              setStaffRoute('staff-student-profile');
            }}
          />
        ) : null}

        {staffRoute === 'teacher-lessons' && session.role === 'Teacher' ? (
          <LessonPlannerPage
            token={session.token}
            students={workspace.students}
            classes={workspace.classes}
          />
        ) : null}

        {staffRoute === 'staff-accessibility' ? (
          <AccessibilityPanel
            role={session.role === 'Administrator' ? 'Administrator' : 'Teacher'}
            token={session.token}
            students={workspace.students}
          />
        ) : null}

        {staffRoute === 'staff-settings' ? (
          <StaffSettingsPage
            token={session.token}
            currentUser={workspace.currentUser}
            institutionName={workspace.settings.institutionName}
            teacherInviteCode={workspace.settings.teacherInviteCode}
            onRefresh={() => refreshWorkspace(session.token)}
          />
        ) : null}
      </StaffLayout>
    );
  }

  // --- Public / Sign-In Flows ---
  if (publicView === 'access') {
    return (
      <AccessSelectionPage
        onBackHome={() => setPublicView('landing')}
        onSelectStaff={() => setPublicView('staff-login')}
        onSelectStudent={() => setPublicView('student-select')}
      />
    );
  }

  if (publicView === 'staff-login') {
    return (
      <StaffLoginPage
        onBack={() => setPublicView('access')}
        onBackHome={() => setPublicView('landing')}
        onGoSignUp={() => setPublicView('teacher-signup')}
        onAuthenticated={handleStaffAuthenticated}
      />
    );
  }

  if (publicView === 'teacher-signup') {
    return (
      <TeacherSignUpPage
        onBackLogin={() => setPublicView('staff-login')}
        onBackHome={() => setPublicView('landing')}
      />
    );
  }

  if (publicView === 'student-select') {
    return (
      <StudentProfileSelectionPage
        onBack={() => setPublicView('access')}
        onBackHome={() => setPublicView('landing')}
        onSelectStudent={(stu) => {
          setSelectedDirectoryStudent(stu);
          setPublicView('student-pin');
        }}
      />
    );
  }

  if (publicView === 'student-pin' && selectedDirectoryStudent) {
    return (
      <StudentPinLoginPage
        student={selectedDirectoryStudent}
        onBack={() => setPublicView('student-select')}
        onAuthenticated={handleStudentAuthenticated}
      />
    );
  }

  return <LandingPage onGetStarted={() => setPublicView('access')} />;
}
