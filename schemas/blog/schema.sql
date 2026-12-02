CREATE SCHEMA IF NOT EXISTS app_<ID>;

CREATE TABLE IF NOT EXISTS app_<ID>.posts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  content TEXT,
  excerpt TEXT,
  featured_image TEXT,
  author_id UUID,
  published BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE app_<ID>.posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view published posts" ON app_<ID>.posts FOR SELECT USING (published = true OR auth.uid() = author_id);
CREATE POLICY "Authors can manage own posts" ON app_<ID>.posts FOR ALL USING (auth.uid() = author_id);

CREATE TABLE IF NOT EXISTS app_<ID>.categories (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT
);
ALTER TABLE app_<ID>.categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view categories" ON app_<ID>.categories FOR SELECT USING (true);

CREATE TABLE IF NOT EXISTS app_<ID>.post_categories (
  post_id UUID REFERENCES app_<ID>.posts(id) ON DELETE CASCADE,
  category_id UUID REFERENCES app_<ID>.categories(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, category_id)
);
ALTER TABLE app_<ID>.post_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view post categories" ON app_<ID>.post_categories FOR SELECT USING (true);

CREATE TABLE IF NOT EXISTS app_<ID>.comments (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  post_id UUID REFERENCES app_<ID>.posts(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  author_email TEXT,
  content TEXT NOT NULL,
  approved BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE app_<ID>.comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read approved comments" ON app_<ID>.comments FOR SELECT USING (approved = true);
CREATE POLICY "Anyone can create comments" ON app_<ID>.comments FOR INSERT WITH CHECK (true);

CREATE TABLE IF NOT EXISTS app_<ID>.newsletter (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  subscribed BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE app_<ID>.newsletter ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can subscribe" ON app_<ID>.newsletter FOR INSERT WITH CHECK (true);
