CREATE SCHEMA IF NOT EXISTS app_<ID>;

CREATE TABLE IF NOT EXISTS app_<ID>.users (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE app_<ID>.users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own data" ON app_<ID>.users FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update own data" ON app_<ID>.users FOR UPDATE USING (auth.uid() = id);

CREATE TABLE IF NOT EXISTS app_<ID>.products (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  price NUMERIC(10,2) NOT NULL,
  image_url TEXT,
  category TEXT,
  stock INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE app_<ID>.products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view products" ON app_<ID>.products FOR SELECT USING (true);
CREATE POLICY "Staff can manage products" ON app_<ID>.products FOR ALL USING (auth.uid() IN (SELECT id FROM app_<ID>.users));

CREATE TABLE IF NOT EXISTS app_<ID>.orders (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES app_<ID>.users(id) ON DELETE CASCADE,
  status TEXT DEFAULT 'pending',
  total NUMERIC(10,2) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE app_<ID>.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own orders" ON app_<ID>.orders FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create orders" ON app_<ID>.orders FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS app_<ID>.order_items (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  order_id UUID REFERENCES app_<ID>.orders(id) ON DELETE CASCADE,
  product_id UUID REFERENCES app_<ID>.products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL,
  price NUMERIC(10,2) NOT NULL
);
ALTER TABLE app_<ID>.order_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own order items" ON app_<ID>.order_items FOR SELECT USING (auth.uid() IN (SELECT user_id FROM app_<ID>.orders WHERE id = order_id));
CREATE POLICY "Users can create order items" ON app_<ID>.order_items FOR INSERT WITH CHECK (auth.uid() IN (SELECT user_id FROM app_<ID>.orders WHERE id = order_id));

CREATE TABLE IF NOT EXISTS app_<ID>.categories (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT
);
ALTER TABLE app_<ID>.categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view categories" ON app_<ID>.categories FOR SELECT USING (true);
