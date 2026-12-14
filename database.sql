-- SQLite (có thể đổi sang MySQL: INTEGER PRIMARY KEY AUTOINCREMENT -> INT AUTO_INCREMENT PRIMARY KEY)
CREATE TABLE IF NOT EXISTS users(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 role TEXT NOT NULL CHECK(role IN('admin','teacher','student')),
 username TEXT UNIQUE NOT NULL, email TEXT, password_hash TEXT NOT NULL, full_name TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','active','rejected','locked')),
 created_at TEXT DEFAULT CURRENT_TIMESTAMP);
-- Ngân hàng đề: exams (cấu hình) + questions
CREATE TABLE IF NOT EXISTS exams(
 id INTEGER PRIMARY KEY AUTOINCREMENT, teacher_id INTEGER NOT NULL REFERENCES users(id),
 title TEXT NOT NULL, code TEXT UNIQUE NOT NULL, duration_min INTEGER NOT NULL,
 open_at TEXT NOT NULL, close_at TEXT NOT NULL,           -- ISO UTC; hiển thị theo Asia/Ho_Chi_Minh
 shuffle_q INTEGER DEFAULT 0, shuffle_a INTEGER DEFAULT 0, question_limit INTEGER DEFAULT 0,
 show_answers INTEGER DEFAULT 2,                           -- 1: điểm + đáp án; 2: chỉ điểm
 max_violations INTEGER DEFAULT 3, require_id INTEGER DEFAULT 0, one_per_device INTEGER DEFAULT 1, class_id INTEGER,
 source_file TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS questions(
 id INTEGER PRIMARY KEY AUTOINCREMENT, exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
 content TEXT NOT NULL, options TEXT NOT NULL, correct_index INTEGER NOT NULL, explanation TEXT);
-- Lịch sử làm bài + bảng điểm
CREATE TABLE IF NOT EXISTS attempts(
 id INTEGER PRIMARY KEY AUTOINCREMENT, exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
 student_name TEXT NOT NULL, student_code TEXT, extra_min INTEGER DEFAULT 0, ip TEXT, device_id TEXT DEFAULT '', token TEXT UNIQUE NOT NULL,
 q_order TEXT NOT NULL, answers TEXT DEFAULT '{}', violations INTEGER DEFAULT 0,
 started_at TEXT NOT NULL, submitted_at TEXT, score REAL, status TEXT DEFAULT 'doing');
CREATE TABLE IF NOT EXISTS violations(
 id INTEGER PRIMARY KEY AUTOINCREMENT, attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
 type TEXT NOT NULL, detail TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS recordings(
 id INTEGER PRIMARY KEY AUTOINCREMENT, attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
 exam_id INTEGER NOT NULL, file_path TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS i_att ON attempts(exam_id); CREATE INDEX IF NOT EXISTS i_q ON questions(exam_id);
CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT, action TEXT, detail TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS classes(id INTEGER PRIMARY KEY AUTOINCREMENT, teacher_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS students(id INTEGER PRIMARY KEY AUTOINCREMENT, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, code TEXT NOT NULL, name TEXT NOT NULL, UNIQUE(class_id,code));
