export interface ScreenDefinition {
  id: string;
  module: string;
  title: string;
  route: string;
  api: string;
  description: string;
}

export const screens: ScreenDefinition[] = [
  { id: 'S01', module: 'Authentication', title: 'Splash', route: '/splash', api: 'auth/session', description: 'Restore session and route to Home or Welcome.' },
  { id: 'S02', module: 'Authentication', title: 'Welcome', route: '/welcome', api: 'none', description: 'Illustration, sign in, get started and privacy link.' },
  { id: 'S03', module: 'Authentication', title: 'Onboarding', route: '/onboarding', api: 'none', description: 'Swipe through features and continue to personalization.' },
  { id: 'S04', module: 'Authentication', title: 'Personalize', route: '/personalize', api: 'preferences', description: 'Name, timezone, currency and optional goals.' },
  { id: 'S05', module: 'Authentication', title: 'Login', route: '/login', api: 'auth/login', description: 'Email and password, Google sign-in, forgot password link.' },
  { id: 'S06', module: 'Authentication', title: 'Registration', route: '/register', api: 'auth/register', description: 'Create an account with terms acceptance and optional referral.' },
  { id: 'S07', module: 'Authentication', title: 'Forgot password', route: '/forgot', api: 'auth/reset-request', description: 'Request a password reset without revealing account existence.' },
  { id: 'S08', module: 'Authentication', title: 'OTP verification', route: '/verify', api: 'auth/verify', description: 'Enter six-digit code with resend countdown.' },
  { id: 'S09', module: 'Authentication', title: 'Reset password', route: '/reset', api: 'auth/reset', description: 'Choose a new password and revoke old sessions.' },

  { id: 'S10', module: 'Dashboard', title: 'Home dashboard', route: '/home', api: 'dashboard', description: 'Daily mission, week strip, priorities, spending and habits.' },
  { id: 'S11', module: 'Dashboard', title: 'Daily briefing', route: '/briefing', api: 'dashboard/briefing', description: 'Schedule, overdue tasks, budget and habit summary.' },
  { id: 'S12', module: 'Dashboard', title: 'Quick add', route: '/quick-add', api: 'none', description: 'Add a task, expense, income, habit or reminder.' },
  { id: 'S13', module: 'Dashboard', title: 'Notifications', route: '/notifications', api: 'notifications', description: 'Unread notifications with mark as read.' },
  { id: 'S14', module: 'Dashboard', title: 'Global search', route: '/search', api: 'search', description: 'Search owned records across modules.' },
  { id: 'S15', module: 'Dashboard', title: 'More', route: '/more', api: 'none', description: 'Searchable list of every secondary module and setting.' },

  { id: 'S16', module: 'Tasks', title: 'All tasks', route: '/tasks', api: 'tasks', description: 'Today and upcoming filters, search, checkboxes and add.' },
  { id: 'S17', module: 'Tasks', title: 'Create task', route: '/tasks/new', api: 'tasks', description: 'Title, description, due date, priority, recurrence and reminder.' },
  { id: 'S18', module: 'Tasks', title: 'Task details', route: '/tasks/:id', api: 'tasks/:id', description: 'Status, subtasks, edit and delete.' },
  { id: 'S19', module: 'Tasks', title: 'Edit task', route: '/tasks/:id/edit', api: 'tasks/:id', description: 'Edit prefilled task fields.' },
  { id: 'S20', module: 'Tasks', title: 'Completed tasks', route: '/tasks/completed', api: 'tasks', description: 'Completed task history with reopen.' },
  { id: 'S21', module: 'Tasks', title: 'Calendar', route: '/calendar', api: 'tasks?from&to', description: 'Month and week planner with agenda.' },
  { id: 'S22', module: 'Tasks', title: 'Focus timer', route: '/focus', api: 'focus-sessions', description: 'Pomodoro-style focus timer linked to a task.' },

  { id: 'S23', module: 'Finance', title: 'Money dashboard', route: '/money', api: 'finance/summary', description: 'Balance, income, spending, chart, budget and add.' },
  { id: 'S24', module: 'Finance', title: 'All transactions', route: '/transactions', api: 'transactions', description: 'Searchable, filterable transaction list.' },
  { id: 'S25', module: 'Finance', title: 'Add expense', route: '/transactions/expense', api: 'transactions', description: 'Record an expense with category and date.' },
  { id: 'S26', module: 'Finance', title: 'Add income', route: '/transactions/income', api: 'transactions', description: 'Record income with source category.' },
  { id: 'S27', module: 'Finance', title: 'Transaction details', route: '/transactions/:id', api: 'transactions/:id', description: 'Review, edit or delete a transaction.' },
  { id: 'S28', module: 'Finance', title: 'Edit transaction', route: '/transactions/:id/edit', api: 'transactions/:id', description: 'Edit prefilled transaction fields.' },
  { id: 'S29', module: 'Finance', title: 'Monthly budget', route: '/budgets', api: 'budgets', description: 'Category limits, actual spend and remaining.' },
  { id: 'S30', module: 'Finance', title: 'Categories', route: '/categories', api: 'categories', description: 'Manage income and expense categories.' },
  { id: 'S31', module: 'Finance', title: 'Savings goals', route: '/savings', api: 'savings-goals', description: 'Targets, contributions and progress.' },
  { id: 'S32', module: 'Finance', title: 'Subscriptions', route: '/subscriptions', api: 'subscriptions', description: 'Recurring subscriptions and renewal reminders.' },
  { id: 'S33', module: 'Finance', title: 'Financial reports', route: '/reports/finance', api: 'finance/reports', description: 'Category breakdown and CSV export.' },

  { id: 'S34', module: 'Habits', title: 'Habit dashboard', route: '/habits', api: 'habits,habit-logs', description: 'Daily list, streaks and completion toggles.' },
  { id: 'S35', module: 'Habits', title: 'Create habit', route: '/habits/new', api: 'habits', description: 'Name, schedule, target, unit and reminder.' },
  { id: 'S36', module: 'Habits', title: 'Habit details', route: '/habits/:id', api: 'habits/:id,habit-logs', description: 'Schedule, history, target and archive.' },
  { id: 'S37', module: 'Habits', title: 'Edit habit', route: '/habits/:id/edit', api: 'habits/:id', description: 'Update future schedule while preserving history.' },
  { id: 'S38', module: 'Habits', title: 'Habit calendar', route: '/habits/calendar', api: 'habit-logs', description: 'Monthly grid with per-habit status.' },
  { id: 'S39', module: 'Habits', title: 'Habit statistics', route: '/habits/stats', api: 'habits/stats', description: 'Completion rate and streaks by period.' },

  { id: 'S40', module: 'Goals', title: 'My goals', route: '/goals', api: 'goals', description: 'Active and completed goals with progress.' },
  { id: 'S41', module: 'Goals', title: 'Create goal', route: '/goals/new', api: 'goals', description: 'Title, target, unit and deadline.' },
  { id: 'S42', module: 'Goals', title: 'Goal details', route: '/goals/:id', api: 'goals/:id,milestones', description: 'Progress, milestones and updates.' },
  { id: 'S43', module: 'Goals', title: 'Edit goal', route: '/goals/:id/edit', api: 'goals/:id', description: 'Edit goal fields preserving progress.' },
  { id: 'S44', module: 'Goals', title: 'Milestones', route: '/goals/:id/milestones', api: 'milestones', description: 'Manage milestones for a goal.' },

  { id: 'S45', module: 'Career and learning', title: 'Learning dashboard', route: '/learning', api: 'learning/summary', description: 'Skills, weekly study time and recent sessions.' },
  { id: 'S46', module: 'Career and learning', title: 'My skills', route: '/skills', api: 'skills', description: 'Create and update skills.' },
  { id: 'S47', module: 'Career and learning', title: 'Learning roadmap', route: '/roadmap', api: 'roadmap-items', description: 'Ordered topics, resources and completion.' },
  { id: 'S48', module: 'Career and learning', title: 'Add learning activity', route: '/learning/new', api: 'learning-logs', description: 'Log skill, topic, duration and notes.' },
  { id: 'S49', module: 'Career and learning', title: 'Learning progress', route: '/learning/progress', api: 'learning/stats', description: 'Hours by skill and topic completion.' },

  { id: 'S50', module: 'Second Brain', title: 'Notes dashboard', route: '/notes', api: 'notes', description: 'Search notes, filter tags and pin favourites.' },
  { id: 'S51', module: 'Second Brain', title: 'Note editor', route: '/notes/editor/:id?', api: 'notes,notes/:id', description: 'Markdown editor with autosave and conflict handling.' },
  { id: 'S52', module: 'Second Brain', title: 'Bookmarks', route: '/bookmarks', api: 'bookmarks', description: 'Save and search useful links.' },
  { id: 'S53', module: 'Second Brain', title: 'Code snippets', route: '/snippets', api: 'snippets', description: 'Store and copy reusable code snippets.' },

  { id: 'S54', module: 'Digital vault', title: 'Vault dashboard', route: '/vault', api: 'documents', description: 'Biometric gate and private document list.' },
  { id: 'S55', module: 'Digital vault', title: 'Upload document', route: '/vault/upload', api: 'documents/upload', description: 'Pick a file, set category and expiry, then upload securely.' },
  { id: 'S56', module: 'Digital vault', title: 'Document viewer', route: '/vault/:id', api: 'documents/:id', description: 'Preview metadata, download and delete.' },
  { id: 'S57', module: 'Digital vault', title: 'Document categories', route: '/vault/categories', api: 'document-categories', description: 'Manage document categories.' },

  { id: 'S58', module: 'AI assistant', title: 'AI assistant', route: '/assistant', api: 'ai/conversations', description: 'Consent, prompt suggestions and data scope.' },
  { id: 'S59', module: 'AI assistant', title: 'Chat conversation', route: '/assistant/:id', api: 'ai/messages,ai/actions', description: 'Chat with citations and confirmed actions.' },
  { id: 'S60', module: 'AI assistant', title: 'Chat history', route: '/assistant/history', api: 'ai/conversations', description: 'Search and delete past conversations.' },
  { id: 'S61', module: 'AI assistant', title: 'AI preferences', route: '/assistant/settings', api: 'ai/preferences', description: 'Enabled modules, consent and retention.' },

  { id: 'S62', module: 'Achievements', title: 'Achievements dashboard', route: '/achievements', api: 'achievements', description: 'Earned badges, stars and milestones.' },
  { id: 'S63', module: 'Achievements', title: 'Badge collection', route: '/badges', api: 'badges', description: 'Earned and locked badges with criteria.' },
  { id: 'S64', module: 'Achievements', title: 'Achievement celebration', route: '/celebrate/:id', api: 'achievements/:id', description: 'Celebrate a newly earned achievement once.' },
  { id: 'S65', module: 'Achievements', title: 'Personal progress report', route: '/progress', api: 'progress', description: 'Tasks, habits, learning and goals by period.' },

  { id: 'S66', module: 'Reminders', title: 'All reminders', route: '/reminders', api: 'reminders', description: 'Upcoming reminders and enabled state.' },
  { id: 'S67', module: 'Reminders', title: 'Create reminder', route: '/reminders/new', api: 'reminders', description: 'Schedule an event, recurrence and linked record.' },
  { id: 'S68', module: 'Reminders', title: 'Edit reminder', route: '/reminders/:id/edit', api: 'reminders/:id', description: 'Update, cancel or delete a reminder.' },

  { id: 'S69', module: 'Profile and settings', title: 'My profile', route: '/profile', api: 'profile', description: 'Avatar, name, email and account status.' },
  { id: 'S70', module: 'Profile and settings', title: 'Edit profile', route: '/profile/edit', api: 'profile', description: 'Edit name, avatar, timezone and currency.' },
  { id: 'S71', module: 'Profile and settings', title: 'Settings', route: '/settings', api: 'preferences,auth/logout', description: 'Theme, notifications, security, data, legal and logout.' },
  { id: 'S72', module: 'Profile and settings', title: 'Theme settings', route: '/settings/theme', api: 'preferences', description: 'Choose retro light, optional dark or system theme.' },
  { id: 'S73', module: 'Profile and settings', title: 'Notification preferences', route: '/settings/notifications', api: 'preferences,push-tokens', description: 'Module toggles and quiet hours.' },
  { id: 'S74', module: 'Profile and settings', title: 'Security and biometric lock', route: '/settings/security', api: 'auth/sessions', description: 'Biometric lock and active session management.' },
  { id: 'S75', module: 'Profile and settings', title: 'Data backup and export', route: '/settings/data', api: 'exports', description: 'Request a private data export.' },
  { id: 'S76', module: 'Profile and settings', title: 'Privacy policy', route: '/legal/privacy', api: 'legal/privacy', description: 'Versioned privacy policy.' },
  { id: 'S77', module: 'Profile and settings', title: 'Terms and conditions', route: '/legal/terms', api: 'legal/terms', description: 'Versioned terms and conditions.' },
  { id: 'S78', module: 'Profile and settings', title: 'Delete account', route: '/settings/delete', api: 'account', description: 'Confirm consequences and queue account deletion.' },

  { id: 'S79', module: 'Support', title: 'Help center', route: '/help', api: 'help', description: 'Search frequently asked questions.' },
  { id: 'S80', module: 'Support', title: 'Send feedback', route: '/feedback', api: 'feedback', description: 'Send feedback with optional contact.' },

  { id: 'S81', module: 'Together', title: 'Refer a friend', route: '/together/refer', api: 'referrals', description: 'Share your referral code and view invitations.' },
  { id: 'S82', module: 'Together', title: 'Friends and requests', route: '/together/friends', api: 'friends', description: 'Find friends by code and manage requests.' },
  { id: 'S83', module: 'Together', title: 'Shared workspace', route: '/together/:id', api: 'spaces', description: 'Overview of a shared pair workspace.' },
  { id: 'S84', module: 'Together', title: 'Shared goals', route: '/together/:id/goals', api: 'shared-goals', description: 'Create shared goals and log contributions.' },
  { id: 'S85', module: 'Together', title: 'Shared tasks', route: '/together/:id/tasks', api: 'shared-tasks', description: 'Shared checklist with assignees.' },
  { id: 'S86', module: 'Together', title: 'Shared habits', route: '/together/:id/habits', api: 'shared-habits', description: 'Shared habits with individual check-ins.' },
  { id: 'S87', module: 'Together', title: 'Shared reminders and calendar', route: '/together/:id/calendar', api: 'shared-reminders', description: 'Shared events and reminders.' },
  { id: 'S88', module: 'Together', title: 'Shared progress and encouragement', route: '/together/:id/progress', api: 'shared-activity', description: 'Shared activity feed and reactions.' },
  { id: 'S89', module: 'Together', title: 'Friend privacy and safety', route: '/together/:id/settings', api: 'spaces/:id/preferences', description: 'Permissions, mute, leave, block and report.' },

  { id: 'S90', module: 'Voice and accessibility', title: 'Voice setup', route: '/voice/setup', api: 'preferences', description: 'Language picker, microphone permission and test recording.' },
  { id: 'S91', module: 'Voice and accessibility', title: 'Voice command', route: '/voice/command', api: 'voice/interpret', description: 'Speak a command, review intent and confirm.' },
  { id: 'S92', module: 'Voice and accessibility', title: 'Accessibility preferences', route: '/voice/settings', api: 'preferences', description: 'Language, read aloud, speech speed and simplified mode.' },
];

export const screenCountByModule = screens.reduce<Record<string, number>>((acc, screen) => {
  acc[screen.module] = (acc[screen.module] ?? 0) + 1;
  return acc;
}, {});

export interface ModuleLink {
  key: string;
  title: string;
  subtitle: string;
  icon: string;
  href: string;
  accent: 'coral' | 'cyan' | 'green' | 'blue' | 'yellow';
  keywords?: string;
}

export const moreModules: ModuleLink[] = [
  { key: 'account', title: 'My profile', subtitle: 'Account, timezone and currency', icon: 'person-outline', href: '/profile', accent: 'cyan', keywords: 'profile account settings' },
  { key: 'settings', title: 'Settings', subtitle: 'Theme, notifications, security and data', icon: 'options-outline', href: '/settings', accent: 'blue', keywords: 'settings preferences theme notifications' },
  { key: 'goals', title: 'Goals', subtitle: 'Big goals, milestones and progress', icon: 'flag-outline', href: '/goals', accent: 'green', keywords: 'goals milestones' },
  { key: 'learning', title: 'Career & learning', subtitle: 'Skills, roadmap and study time', icon: 'school-outline', href: '/learning', accent: 'yellow', keywords: 'learning skills roadmap study career' },
  { key: 'notes', title: 'Second Brain', subtitle: 'Notes, bookmarks and code snippets', icon: 'book-outline', href: '/notes', accent: 'coral', keywords: 'notes bookmarks snippets' },
  { key: 'vault', title: 'Digital vault', subtitle: 'Private, locked document storage', icon: 'lock-closed-outline', href: '/vault', accent: 'blue', keywords: 'vault documents files locker' },
  { key: 'assistant', title: 'AI assistant', subtitle: 'Ask about your data with consent', icon: 'sparkles-outline', href: '/assistant', accent: 'coral', keywords: 'ai assistant chat' },
  { key: 'achievements', title: 'Achievements', subtitle: 'Badges, stars and progress reports', icon: 'trophy-outline', href: '/achievements', accent: 'yellow', keywords: 'achievements badges rewards progress' },
  { key: 'reminders', title: 'Reminders', subtitle: 'Never miss what matters', icon: 'notifications-outline', href: '/reminders', accent: 'cyan', keywords: 'reminders notifications' },
  { key: 'together', title: 'Together', subtitle: 'Shared goals, tasks and habits with friends', icon: 'people-outline', href: '/together', accent: 'green', keywords: 'together friends shared goals tasks habits refer' },
  { key: 'voice', title: 'Voice & accessibility', subtitle: 'Speak commands and tune accessibility', icon: 'mic-outline', href: '/voice/settings', accent: 'blue', keywords: 'voice accessibility microphone speech' },
  { key: 'support', title: 'Help & support', subtitle: 'Help center and feedback', icon: 'help-buoy-outline', href: '/help', accent: 'coral', keywords: 'help support faq feedback' },
];
