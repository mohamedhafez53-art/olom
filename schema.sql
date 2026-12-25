-- قاعدة بيانات منصة الدروس — النسخة الأولى
CREATE TABLE IF NOT EXISTS students (
  phone        TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  parent_phone TEXT NOT NULL,
  grade_id     TEXT NOT NULL,
  pin_hash     TEXT NOT NULL,
  pin_salt     TEXT NOT NULL,
  verified     INTEGER NOT NULL DEFAULT 0,
  otp_code     TEXT,
  otp_expires  TEXT,
  created_at   TEXT NOT NULL,
  verified_at  TEXT
);

CREATE TABLE IF NOT EXISTS attempts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  phone       TEXT NOT NULL,
  exam_id     TEXT NOT NULL,
  lesson_id   TEXT NOT NULL,
  chapter_id  TEXT,
  answers     TEXT NOT NULL,
  correct     INTEGER NOT NULL,
  total       INTEGER NOT NULL,
  pct         INTEGER NOT NULL,
  is_official INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempts_phone_exam ON attempts(phone, exam_id);
CREATE INDEX IF NOT EXISTS idx_attempts_created ON attempts(created_at);

CREATE TABLE IF NOT EXISTS watch (
  phone      TEXT NOT NULL,
  lesson_id  TEXT NOT NULL,
  seconds    INTEGER NOT NULL DEFAULT 0,
  duration   INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (phone, lesson_id)
);

CREATE TABLE IF NOT EXISTS config (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
