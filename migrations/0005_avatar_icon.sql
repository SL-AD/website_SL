-- 用户头像 / 服务器图标
ALTER TABLE users ADD COLUMN avatar TEXT;
ALTER TABLE servers ADD COLUMN icon TEXT;
