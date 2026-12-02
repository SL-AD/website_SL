-- 初始内容（可重复执行，使用 INSERT OR IGNORE）
INSERT OR IGNORE INTO servers (slug, name, address, port, description, tags, accent)
VALUES (
  'huangpu',
  '『CN』黄埔军校测试服',
  '43.226.58.245',
  43105,
  '特殊角色 / 原创玩法 / 稳定 60 tick。VT 接管开局，回合内会刷新 440 攻击小组、GOC 物理部门、献祭打击小组等支援；Area-02 实验武器、咒术回战角色、CDK 兑换、等级与称号系统全部在线。',
  '特殊角色,VIP,原创玩法,EXILED',
  '#00E5FF'
);

INSERT OR IGNORE INTO posts (slug, title, body)
VALUES (
  'welcome',
  '黄埔军校测试服网站上线',
  '这里是『CN』黄埔军校测试服的官方网站。

你可以在这里查看服务器状态、浏览更新日志、阅读公告，注册账号后还能参与评论（支持修改用户名）。

紧急公告会以红色横幅的形式出现在所有页面顶部，普通公告只在公告页与服务器页面显示。'
);

INSERT OR IGNORE INTO announcements (title, body, kind, pinned)
VALUES (
  '欢迎来到黄埔军校测试服',
  '服务器 24 小时开放，支持特殊角色与原创玩法。加入 QQ 群 821197480 获取最新开服信息。',
  'normal',
  1
);

INSERT OR IGNORE INTO announcements (title, body, kind, pinned)
VALUES (
  '服务器维护通知',
  '每周三凌晨会进行例行维护，维护前会在群内提前通知，请留意紧急公告。',
  'normal',
  0
);
