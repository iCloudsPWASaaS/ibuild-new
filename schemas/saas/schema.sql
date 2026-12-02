CREATE SCHEMA IF NOT EXISTS app_<ID>;

CREATE TABLE IF NOT EXISTS app_<ID>.profiles (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT,
  avatar_url TEXT,
  role TEXT DEFAULT 'member',
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE app_<ID>.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own profile" ON app_<ID>.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update own profile" ON app_<ID>.profiles FOR UPDATE USING (auth.uid() = id);

CREATE TABLE IF NOT EXISTS app_<ID>.teams (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  owner_id UUID REFERENCES app_<ID>.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE app_<ID>.teams ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Team members can view team" ON app_<ID>.teams FOR SELECT USING (auth.uid() IN (SELECT profile_id FROM app_<ID>.team_members WHERE team_id = id));
CREATE POLICY "Owner can manage team" ON app_<ID>.teams FOR ALL USING (auth.uid() = owner_id);

CREATE TABLE IF NOT EXISTS app_<ID>.team_members (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  team_id UUID REFERENCES app_<ID>.teams(id) ON DELETE CASCADE,
  profile_id UUID REFERENCES app_<ID>.profiles(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'member',
  invited_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (team_id, profile_id)
);
ALTER TABLE app_<ID>.team_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Team members can view roster" ON app_<ID>.team_members FOR SELECT USING (auth.uid() IN (SELECT profile_id FROM app_<ID>.team_members WHERE team_id = team_id));
CREATE POLICY "Owner can manage members" ON app_<ID>.team_members FOR ALL USING (auth.uid() IN (SELECT owner_id FROM app_<ID>.teams WHERE id = team_id));

CREATE TABLE IF NOT EXISTS app_<ID>.projects (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  team_id UUID REFERENCES app_<ID>.teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE app_<ID>.projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Team members can view projects" ON app_<ID>.projects FOR SELECT USING (auth.uid() IN (SELECT profile_id FROM app_<ID>.team_members WHERE team_id = team_id));
CREATE POLICY "Team members can create projects" ON app_<ID>.projects FOR INSERT WITH CHECK (auth.uid() IN (SELECT profile_id FROM app_<ID>.team_members WHERE team_id = team_id));
CREATE POLICY "Team members can update own projects" ON app_<ID>.projects FOR UPDATE USING (auth.uid() IN (SELECT profile_id FROM app_<ID>.team_members WHERE team_id = team_id));

CREATE TABLE IF NOT EXISTS app_<ID>.tasks (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  project_id UUID REFERENCES app_<ID>.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  assignee_id UUID REFERENCES app_<ID>.profiles(id) ON DELETE SET NULL,
  status TEXT DEFAULT 'todo',
  priority TEXT DEFAULT 'medium',
  due_date TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE app_<ID>.tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Team members can view tasks" ON app_<ID>.tasks FOR SELECT USING (auth.uid() IN (SELECT profile_id FROM app_<ID>.team_members WHERE team_id IN (SELECT team_id FROM app_<ID>.projects WHERE id = project_id)));
CREATE POLICY "Team members can create tasks" ON app_<ID>.tasks FOR INSERT WITH CHECK (auth.uid() IN (SELECT profile_id FROM app_<ID>.team_members WHERE team_id IN (SELECT team_id FROM app_<ID>.projects WHERE id = project_id)));
CREATE POLICY "Team members can update tasks" ON app_<ID>.tasks FOR UPDATE USING (auth.uid() IN (SELECT profile_id FROM app_<ID>.team_members WHERE team_id IN (SELECT team_id FROM app_<ID>.projects WHERE id = project_id)));
