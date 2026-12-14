require('dotenv').config();
const express=require('express'),Database=require('better-sqlite3'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken'),
 multer=require('multer'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {PORT=3000,ADMIN_USER='admin',ADMIN_PASS='Admin@123',DB_FILE='exam.db',GEMINI_MODEL='gemini-3.5-flash',GEMINI_API_KEY='',DATA_DIR=''}=process.env;
const DATA=DATA_DIR?path.resolve(DATA_DIR):__dirname; // nơi lưu exam.db + uploads (trên Render: đường dẫn Persistent Disk)
let JWT_SECRET=process.env.JWT_SECRET||'';if(['change-me','doi-chuoi-ngau-nhien-dai'].includes(JWT_SECRET)||JWT_SECRET.length<16){JWT_SECRET=crypto.randomBytes(32).toString('hex');console.warn('[!] JWT_SECRET chưa đặt hoặc quá yếu: dùng khóa tạm, mọi người phải đăng nhập lại sau mỗi lần khởi động.')}
if(ADMIN_PASS==='Admin@123')console.warn('[!] Đang dùng mật khẩu admin mặc định, hãy đổi ADMIN_PASS.');
if(!GEMINI_API_KEY)console.warn('[!] Chưa có GEMINI_API_KEY: chức năng tạo đề bằng AI sẽ không chạy.');
const U=path.join(DATA,'uploads');['exams','recordings'].forEach(d=>fs.mkdirSync(path.join(U,d),{recursive:true}));
const db=new Database(path.resolve(DATA,DB_FILE));db.pragma('foreign_keys=ON');db.pragma('journal_mode=WAL');db.exec(fs.readFileSync(path.join(__dirname,'database.sql'),'utf8'));try{db.exec('ALTER TABLE users ADD COLUMN email TEXT')}catch{}try{db.exec('ALTER TABLE questions ADD COLUMN explanation TEXT')}catch{}try{db.exec('ALTER TABLE attempts ADD COLUMN ip TEXT')}catch{}try{db.exec('ALTER TABLE attempts ADD COLUMN extra_min INTEGER DEFAULT 0')}catch{}try{db.exec('ALTER TABLE exams ADD COLUMN class_id INTEGER')}catch{}try{db.exec('ALTER TABLE attempts ADD COLUMN device_id TEXT')}catch{}try{db.exec('ALTER TABLE exams ADD COLUMN one_per_device INTEGER DEFAULT 1')}catch{}
if(!db.prepare("SELECT 1 FROM users WHERE role='admin'").get())
 db.prepare("INSERT INTO users(role,username,password_hash,full_name,status) VALUES('admin',?,?,'Admin','active')").run(ADMIN_USER,bcrypt.hashSync(ADMIN_PASS,10));
const app=express();app.set('trust proxy',1);app.use(express.json({limit:'2mb'}));app.use((q,s,n)=>{s.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Permissions-Policy':'camera=(self), microphone=(self), geolocation=()'});n()});
app.get('/healthz',(q,s)=>s.send('ok'));
app.use(express.static(path.join(__dirname,'public')));
const up=multer({dest:path.join(U,'exams'),limits:{fileSize:20e6}}),upRec=multer({dest:path.join(U,'recordings'),limits:{fileSize:500e6}});
const h=f=>(q,s)=>Promise.resolve().then(()=>f(q,s)).catch(e=>s.status(e.status||500).json({error:e.message}));
const bad=(s,m,c=400)=>s.status(c).json({error:m}),shuf=a=>{for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
const log=(u,a,d='')=>db.prepare('INSERT INTO logs(user,action,detail) VALUES(?,?,?)').run(u,a,String(d));
const rm=p=>{try{fs.unlinkSync(path.join(DATA,p))}catch{}},E=(m,c=400)=>Object.assign(new Error(m),{status:c}),iso=v=>{const t=Date.parse(v);if(isNaN(t))throw E('Giờ mở/đóng không hợp lệ');return new Date(t).toISOString()},
 win=b=>{const o=iso(b.open_at),c=iso(b.close_at);if(Date.parse(c)<=Date.parse(o))throw E('Giờ đóng phải sau giờ mở');return[o,c]};
const auth=(...roles)=>(q,s,n)=>{try{const t=(q.headers.authorization||'').slice(7)||(q.method==='GET'?q.query.t:'');const p=jwt.verify(t,JWT_SECRET);
 const u=db.prepare('SELECT * FROM users WHERE id=?').get(p.id);if(!u||u.status!=='active'||(roles.length&&!roles.includes(u.role)))throw 0;q.user=u;n()}catch{bad(s,'Không có quyền',401)}};

const hits=new Map(),hit=ip=>{const t=Date.now(),a=(hits.get(ip)||[]).filter(x=>t-x<9e5);a.push(t);hits.set(ip,a)};
app.use(['/api/login','/api/register'],(q,s,n)=>{const t=Date.now();if((hits.get(q.ip)||[]).filter(x=>t-x<9e5).length>=10)return bad(s,'Thử quá nhiều lần, vui lòng đợi 15 phút',429);n()});
setInterval(()=>{const t=Date.now();hits.forEach((a,k)=>{if(!a.some(x=>t-x<9e5))hits.delete(k)})},6e5).unref();
// ---------- Tài khoản ----------
app.post('/api/register',h((q,s)=>{hit(q.ip);const{username,email,password}=q.body;if(!/^[a-z0-9_.]{4,50}$/i.test(username||'')||!/^\S+@\S+\.\S+$/.test(email||'')||(password||'').length<6)return bad(s,'Thông tin chưa hợp lệ');
 if(db.prepare('SELECT 1 FROM users WHERE lower(username)=lower(?)').get(String(username)))return bad(s,'Tên đăng nhập đã tồn tại');
 db.prepare("INSERT INTO users(role,username,email,password_hash,full_name,status) VALUES('teacher',?,?,?,?,'pending')").run(username,email,bcrypt.hashSync(password,10),username);s.json({ok:1})}));
app.post('/api/login',h((q,s)=>{const u=db.prepare('SELECT * FROM users WHERE username=?').get(String(q.body.username||''));
 if(!u||!bcrypt.compareSync(String(q.body.password||''),u.password_hash)){hit(q.ip);return bad(s,'Sai tài khoản hoặc mật khẩu',401)}
 if(u.status!=='active')return bad(s,{pending:'Tài khoản đang chờ Admin duyệt',rejected:'Tài khoản đã bị từ chối',locked:'Tài khoản đã bị khóa'}[u.status],403);
 log(u.username,'đăng nhập');s.json({token:jwt.sign({id:u.id},JWT_SECRET,{expiresIn:'12h'}),role:u.role,name:u.full_name})}));

// ---------- Admin ----------
app.get('/api/admin/users',auth('admin'),(q,s)=>s.json(db.prepare("SELECT id,username,email,status,created_at FROM users WHERE role!='admin' ORDER BY id DESC").all()));
app.post('/api/admin/users/:id/status',auth('admin'),(q,s)=>{if(!['active','rejected','locked'].includes(q.body.status))return bad(s,'Trạng thái sai');
 db.prepare("UPDATE users SET status=? WHERE id=? AND role!='admin'").run(q.body.status,q.params.id);log(q.user.username,'đổi trạng thái GV',q.params.id+' → '+q.body.status);s.json({ok:1})});
app.delete('/api/exams/:id',auth('admin','teacher'),(q,s)=>{const e=db.prepare('SELECT * FROM exams WHERE id=?').get(q.params.id);
 if(!e||(q.user.role!=='admin'&&e.teacher_id!==q.user.id))return bad(s,'Không tìm thấy',404);db.prepare('SELECT file_path FROM recordings WHERE exam_id=?').all(e.id).forEach(r=>rm(r.file_path));if(e.source_file)rm('uploads/exams/'+e.source_file);db.prepare('DELETE FROM exams WHERE id=?').run(e.id);s.json({ok:1})});

// ---------- Đề thi (Giáo viên/Admin) ----------
const AI_PROMPT='Trích xuất toàn bộ câu hỏi trắc nghiệm trong tài liệu. Giữ công thức toán dạng LaTeX trong $...$ (nhớ viết đôi dấu gạch chéo ngược trong JSON, ví dụ \\\\frac). Chỉ trả về một mảng JSON, không giải thích: [{"content":"nội dung câu","options":["A","B","C","D"],"correct":0}] với "correct" là chỉ số đáp án đúng (bắt đầu từ 0). Nếu tài liệu không có đáp án, hãy tự giải.';
function parseJsonArr(t){t=String(t||'').replace(/^```(?:json)?\s*|\s*```$/g,'').trim();const a=t.indexOf('[');if(a<0)throw 0;
 for(const x of [t.slice(a,t.lastIndexOf(']')+1),t.slice(a,t.lastIndexOf('}')+1)+']'])for(const y of [x,x.replace(/\\(?!["\\\/bfnrtu])/g,'\\\\')]){try{const r=JSON.parse(y);if(Array.isArray(r))return r}catch{}}
 throw 0}
const fixTex=v=>String(v).replace(/\f/g,'\\f').replace(/\x08/g,'\\b').replace(/\t/g,'\\t').replace(/\r/g,'\\r'); // \frac,\beta,\text,\rho bị JSON hiểu nhầm thành ký tự điều khiển
async function aiParse(f){if(!GEMINI_API_KEY)throw E('Chưa cấu hình GEMINI_API_KEY (trong file .env hoặc biến môi trường)',500);
 const ext=path.extname(f.originalname).toLowerCase(),buf=fs.readFileSync(f.path),b64=buf.toString('base64');
 const mime={'.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'}[ext];
 const part=mime?{inlineData:{mimeType:mime,data:b64}}:{text:ext==='.docx'?(await require('mammoth').extractRawText({path:f.path})).value:buf.toString('utf8')};
 const{text:t,finish}=await callGemini([part,{text:AI_PROMPT}],{temperature:0.2});
 let a;try{a=parseJsonArr(t)}catch{throw E('Không đọc được kết quả AI'+(finish==='MAX_TOKENS'?' (đề quá dài, hãy chia nhỏ file)':', hãy thử lại'),502)}
 return a.filter(x=>x&&x.content&&Array.isArray(x.options)&&x.options.length>1&&x.options.length<=8&&Number.isInteger(x.correct)&&x.options[x.correct]!=null).slice(0,500)
  .map(x=>({content:fixTex(x.content),options:x.options.map(fixTex),correct:x.correct}))}
app.post('/api/exams',auth('teacher','admin'),up.single('file'),h(async(q,s)=>{const b=q.body;if(!q.file)return bad(s,'Chưa chọn file câu hỏi');
 const fail=(m,c)=>{rm('uploads/exams/'+q.file.filename);return bad(s,m,c)},ext=path.extname(q.file.originalname).toLowerCase();
 if(!String(b.title||'').trim()||!b.open_at||!b.close_at||!(+b.duration_min>0))return fail('Thiếu thông tin cấu hình');
 let tw;try{tw=win(b)}catch(e){return fail(e.message)}
 if(!['.txt','.md','.pdf','.docx','.png','.jpg','.jpeg','.webp'].includes(ext))return fail('Định dạng file chưa hỗ trợ (dùng Word .docx, PDF, TXT hoặc ảnh). File .doc cũ hãy lưu lại thành .docx');
 let qs;try{qs=await aiParse(q.file)}catch(e){rm('uploads/exams/'+q.file.filename);throw e}
 if(!qs.length)return fail('AI không tách được câu hỏi nào');
 const code=crypto.randomBytes(4).toString('hex'),cid=+b.class_id&&db.prepare('SELECT id FROM classes WHERE id=? AND teacher_id=?').get(+b.class_id,q.user.id)?+b.class_id:null;
 const id=db.transaction(()=>{const id=db.prepare(`INSERT INTO exams(teacher_id,title,code,duration_min,open_at,close_at,shuffle_q,shuffle_a,question_limit,show_answers,max_violations,require_id,source_file,one_per_device,class_id)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(q.user.id,String(b.title).trim().slice(0,200),code,Math.min(600,Math.floor(+b.duration_min)),tw[0],tw[1],b.shuffle_q==='1'?1:0,b.shuffle_a==='1'?1:0,Math.max(0,Math.floor(+b.question_limit)||0),b.show_answers==='1'?1:2,Math.max(0,Math.floor(+b.max_violations)||0),b.require_id==='1'?1:0,q.file.filename,b.one_per_device==='0'?0:1,cid).lastInsertRowid;
  const ins=db.prepare('INSERT INTO questions(exam_id,content,options,correct_index) VALUES(?,?,?,?)');qs.forEach(x=>ins.run(id,x.content,JSON.stringify(x.options),x.correct));return id})();
 log(q.user.username,'tạo đề',b.title);s.json({id,code,questions:qs.length})}));
app.get('/api/exams',auth('teacher','admin'),(q,s)=>s.json(db.prepare(`SELECT e.*,u.full_name teacher,(SELECT COUNT(*) FROM questions WHERE exam_id=e.id) total_q,(SELECT COUNT(*) FROM attempts WHERE exam_id=e.id) n FROM exams e JOIN users u ON u.id=e.teacher_id
 ${q.user.role==='admin'?'':'WHERE e.teacher_id='+(+q.user.id)} ORDER BY e.id DESC`).all()));
app.get('/api/exams/:id/results',auth('teacher','admin'),(q,s)=>{const e=db.prepare('SELECT * FROM exams WHERE id=?').get(q.params.id);
 if(!e||(q.user.role!=='admin'&&e.teacher_id!==q.user.id))return bad(s,'Không tìm thấy',404);
 s.json(db.prepare(`SELECT a.id,student_name,student_code,score,status,violations,started_at,submitted_at,ip,
 (SELECT group_concat(type||' @'||created_at,'; ') FROM violations v WHERE v.attempt_id=a.id) log,(SELECT id FROM recordings r WHERE r.attempt_id=a.id) rec_id FROM attempts a WHERE exam_id=? ORDER BY a.id DESC`).all(e.id))});
app.get('/api/recordings',auth('teacher','admin'),(q,s)=>s.json(db.prepare(`SELECT r.id,r.created_at,a.student_name,e.title FROM recordings r JOIN attempts a ON a.id=r.attempt_id JOIN exams e ON e.id=r.exam_id
 ${q.user.role==='admin'?'':'WHERE e.teacher_id='+(+q.user.id)} ORDER BY r.id DESC`).all()));
app.get('/api/recordings/:id/file',auth('teacher','admin'),(q,s)=>{const r=db.prepare('SELECT r.*,e.teacher_id FROM recordings r JOIN exams e ON e.id=r.exam_id WHERE r.id=?').get(q.params.id);
 if(!r||(q.user.role!=='admin'&&r.teacher_id!==q.user.id))return bad(s,'Không tìm thấy',404);s.type('video/webm').sendFile(path.join(DATA,r.file_path))});

// ---------- Học sinh ----------
const exam=c=>db.prepare('SELECT * FROM exams WHERE code=?').get(c);
app.get('/api/public/exam/:code',(q,s)=>{const e=exam(q.params.code);if(!e)return bad(s,'Không tìm thấy đề',404);
 s.json({title:e.title,open_at:e.open_at,close_at:e.close_at,duration_min:e.duration_min,require_id:e.require_id,roster:e.class_id?1:0,now:Date.now()})});
const deadline=(a,e)=>{const x=(a.extra_min||0)*6e4;return Math.min(Date.parse(a.started_at)+e.duration_min*6e4+x,Date.parse(e.close_at)+x)};
function payload(a){const e=db.prepare('SELECT * FROM exams WHERE id=?').get(a.exam_id),order=JSON.parse(a.q_order);
 return{name:a.student_name,title:e.title,deadline:deadline(a,e),now:Date.now(),max_violations:e.max_violations,violations:a.violations,answers:JSON.parse(a.answers),
 questions:order.map(o=>{const r=db.prepare('SELECT content,options FROM questions WHERE id=?').get(o.id),op=JSON.parse(r.options);return{id:o.id,content:r.content,options:o.p.map(i=>op[i])}})}}
app.post('/api/public/exam/:code/start',h((q,s)=>{const e=exam(q.params.code);if(!e)return bad(s,'Không tìm thấy đề',404);const n=Date.now();
 if(n<Date.parse(e.open_at))return bad(s,'Chưa đến giờ mở đề',403);if(n>=Date.parse(e.close_at))return bad(s,'Đề đã đóng',403);
 let name=String(q.body.name||'').trim().slice(0,100);const sc=String(q.body.student_code||'').trim().slice(0,50);
 if(e.class_id){const st=db.prepare('SELECT * FROM students WHERE class_id=? AND code=?').get(e.class_id,sc);if(!st)return bad(s,'Mã học sinh không có trong danh sách lớp',403);name=st.name;
  const o=db.prepare('SELECT * FROM attempts WHERE exam_id=? AND student_code=? ORDER BY id DESC').get(e.id,sc);if(o){if(!o.submitted_at&&n<deadline(o,e))return s.json({token:o.token,...payload(o)});return bad(s,'Mã học sinh này đã làm bài rồi',403)}}
 if(!name||(e.require_id&&!sc))return bad(s,'Vui lòng nhập đủ thông tin định danh');
 const ip=q.ip,dev=String(q.body.device_id||'').slice(0,64);
 if(e.one_per_device&&!e.class_id){const old=db.prepare("SELECT * FROM attempts WHERE exam_id=? AND (ip=? OR (device_id!='' AND device_id=?)) ORDER BY id DESC").get(e.id,ip,dev);
  if(old){if(!old.submitted_at&&n<deadline(old,e))return s.json({token:old.token,...payload(old)});return bad(s,'Thiết bị/địa chỉ IP này đã làm bài thi này rồi, không thể làm lại',403)}}
 let qs=db.prepare('SELECT id,options FROM questions WHERE exam_id=?').all(e.id);if(e.shuffle_q)shuf(qs);if(e.question_limit>0)qs=qs.slice(0,e.question_limit);
 const order=qs.map(x=>{const p=[...Array(JSON.parse(x.options).length).keys()];if(e.shuffle_a)shuf(p);return{id:x.id,p}}),token=crypto.randomBytes(24).toString('hex');
 db.prepare('INSERT INTO attempts(exam_id,student_name,student_code,token,q_order,started_at,ip,device_id) VALUES(?,?,?,?,?,?,?,?)').run(e.id,name,sc,token,JSON.stringify(order),new Date().toISOString(),ip,dev);
 s.json({token,...payload(db.prepare('SELECT * FROM attempts WHERE token=?').get(token))})}));
const att=(q,s,n)=>{const a=db.prepare('SELECT * FROM attempts WHERE token=?').get(q.headers['x-attempt']||'');if(!a)return bad(s,'Phiên làm bài không hợp lệ',401);q.a=a;n()};
function finish(a){if(a.submitted_at)return;frames.delete(a.id);const order=JSON.parse(a.q_order),ans=JSON.parse(a.answers);let ok=0;
 order.forEach(o=>{const c=db.prepare('SELECT correct_index FROM questions WHERE id=?').get(o.id).correct_index;if(ans[o.id]!=null&&o.p[ans[o.id]]===c)ok++});
 db.prepare("UPDATE attempts SET submitted_at=?,score=?,status='done' WHERE id=?").run(new Date().toISOString(),Math.round(ok/Math.max(order.length,1)*1000)/100,a.id)}
app.get('/api/attempt/state',att,(q,s)=>s.json(q.a.submitted_at?{done:1}:payload(q.a)));
app.post('/api/attempt/save',att,(q,s)=>{const a=q.a,e=db.prepare('SELECT * FROM exams WHERE id=?').get(a.exam_id);
 if(a.submitted_at||Date.now()>deadline(a,e)+3e4)return bad(s,'Bài đã nộp/hết giờ',403);
 const clean_={},src=q.body.answers&&typeof q.body.answers==='object'?q.body.answers:{};JSON.parse(a.q_order).forEach(o=>{const v=src[o.id];if(Number.isInteger(v)&&v>=0&&v<o.p.length)clean_[o.id]=v});
 db.prepare('UPDATE attempts SET answers=? WHERE id=?').run(JSON.stringify(clean_),a.id);s.json({ok:1})});
app.post('/api/attempt/violation',att,(q,s)=>{const a=q.a;if(a.submitted_at)return s.json({locked:1});const e=db.prepare('SELECT * FROM exams WHERE id=?').get(a.exam_id);
 db.prepare('INSERT INTO violations(attempt_id,type,detail) VALUES(?,?,?)').run(a.id,String(q.body.type).slice(0,50),String(q.body.detail||'').slice(0,200));
 const v=a.violations+1;db.prepare('UPDATE attempts SET violations=? WHERE id=?').run(v,a.id);
 if(e.max_violations>0&&v>=e.max_violations){finish(db.prepare('SELECT * FROM attempts WHERE id=?').get(a.id));return s.json({locked:1,violations:v})}s.json({violations:v})});
app.post('/api/attempt/recording',att,upRec.single('video'),(q,s)=>{if(!q.file)return bad(s,'Thiếu video');
 db.prepare('SELECT id,file_path FROM recordings WHERE attempt_id=?').all(q.a.id).forEach(r=>{rm(r.file_path);db.prepare('DELETE FROM recordings WHERE id=?').run(r.id)}); // mỗi bài chỉ giữ 1 video
 const rel=path.join('uploads','recordings',q.a.id+'_'+Date.now()+'.webm');fs.renameSync(q.file.path,path.join(DATA,rel));
 db.prepare('INSERT INTO recordings(attempt_id,exam_id,file_path) VALUES(?,?,?)').run(q.a.id,q.a.exam_id,rel);s.json({ok:1})});
app.post('/api/attempt/submit',att,(q,s)=>{finish(q.a);const a=db.prepare('SELECT * FROM attempts WHERE id=?').get(q.a.id),e=db.prepare('SELECT * FROM exams WHERE id=?').get(a.exam_id),r={score:a.score};
 if(e.show_answers===1){const ans=JSON.parse(a.answers);r.detail=JSON.parse(a.q_order).map(o=>{const x=db.prepare('SELECT * FROM questions WHERE id=?').get(o.id),op=JSON.parse(x.options);
  return{content:x.content,options:o.p.map(i=>op[i]),chosen:ans[o.id]??null,correct:o.p.indexOf(x.correct_index)}})}s.json(r)});

// ---------- Nâng cấp: sửa câu hỏi, thống kê, thêm giờ, xem trực tiếp, quản trị ----------
const own=(q,id)=>{const e=db.prepare('SELECT * FROM exams WHERE id=?').get(id);return e&&(q.user.role==='admin'||e.teacher_id===q.user.id)?e:null};
const T=auth('teacher','admin'),nf=s=>bad(s,'Không tìm thấy',404);
app.get('/api/exams/:id/questions',T,(q,s)=>own(q,q.params.id)?s.json(db.prepare('SELECT id,content,options,correct_index,explanation FROM questions WHERE exam_id=?').all(q.params.id).map(x=>({...x,options:JSON.parse(x.options)}))):nf(s));
app.put('/api/exams/:id/questions/:qid',T,(q,s)=>{if(!own(q,q.params.id))return nf(s);const{content,options,correct_index:k}=q.body;
 if(!content||!Array.isArray(options)||options.length<2||!Number.isInteger(k)||k<0||k>=options.length)return bad(s,'Câu hỏi cần nội dung, ≥ 2 đáp án và đáp án đúng hợp lệ');
 if(q.params.qid==='new')db.prepare('INSERT INTO questions(exam_id,content,options,correct_index) VALUES(?,?,?,?)').run(q.params.id,content,JSON.stringify(options),k);
 else db.prepare('UPDATE questions SET content=?,options=?,correct_index=? WHERE id=? AND exam_id=?').run(content,JSON.stringify(options),k,q.params.qid,q.params.id);s.json({ok:1})});
app.delete('/api/exams/:id/questions/:qid',T,(q,s)=>{if(!own(q,q.params.id))return nf(s);db.prepare('DELETE FROM questions WHERE id=? AND exam_id=?').run(q.params.qid,q.params.id);s.json({ok:1})});
app.get('/api/exams/:id/stats',T,(q,s)=>{const e=own(q,q.params.id);if(!e)return nf(s);
 const at=db.prepare('SELECT q_order,answers,score FROM attempts WHERE exam_id=? AND submitted_at IS NOT NULL').all(e.id),dist=Array(10).fill(0),wr={},tot={},
 qs=Object.fromEntries(db.prepare('SELECT id,content,correct_index FROM questions WHERE exam_id=?').all(e.id).map(x=>[x.id,x]));
 at.forEach(a=>{dist[Math.min(9,Math.floor(a.score||0))]++;const an=JSON.parse(a.answers);JSON.parse(a.q_order).forEach(o=>{if(!qs[o.id])return;tot[o.id]=(tot[o.id]||0)+1;if(an[o.id]==null||o.p[an[o.id]]!==qs[o.id].correct_index)wr[o.id]=(wr[o.id]||0)+1})});
 s.json({n:at.length,dist,hard:Object.keys(tot).map(id=>({content:qs[id].content,rate:Math.round((wr[id]||0)/tot[id]*100)})).sort((a,b)=>b.rate-a.rate).slice(0,5)})});
app.post('/api/attempts/:id/extend',T,(q,s)=>{const a=db.prepare('SELECT a.id,e.teacher_id FROM attempts a JOIN exams e ON e.id=a.exam_id WHERE a.id=?').get(q.params.id);
 if(!a||(q.user.role!=='admin'&&a.teacher_id!==q.user.id))return nf(s);const m=Math.max(1,Math.min(120,+q.body.minutes||0));
 db.prepare("UPDATE attempts SET extra_min=COALESCE(extra_min,0)+?,submitted_at=NULL,status='doing',score=NULL,violations=0 WHERE id=?").run(m,a.id);log(q.user.username,'thêm giờ/mở lại bài',a.id+' +'+m+'p');s.json({ok:1})});
const frames=new Map();setInterval(()=>{const t=Date.now();frames.forEach((f,k)=>{if(t-f.t>3e5)frames.delete(k)})},6e4).unref();
app.post('/api/attempt/frame',att,express.raw({type:'image/jpeg',limit:'300kb'}),(q,s)=>{if(!q.a.submitted_at&&Buffer.isBuffer(q.body)&&q.body.length)frames.set(q.a.id,{b:q.body,t:Date.now()});s.json({ok:1})});
app.get('/api/exams/:id/live',T,(q,s)=>own(q,q.params.id)?s.json(db.prepare('SELECT id,student_name,violations FROM attempts WHERE exam_id=? AND submitted_at IS NULL').all(q.params.id).filter(a=>frames.has(a.id)&&Date.now()-frames.get(a.id).t<15e3)):nf(s));
app.get('/api/live/:aid',T,(q,s)=>{const a=db.prepare('SELECT a.id,e.teacher_id FROM attempts a JOIN exams e ON e.id=a.exam_id WHERE a.id=?').get(q.params.aid),f=a&&frames.get(a.id);
 if(!f||(q.user.role!=='admin'&&a.teacher_id!==q.user.id))return nf(s);s.type('image/jpeg').send(f.b)});
const VD=+process.env.VIDEO_DAYS||30;
const clean=()=>db.prepare("SELECT id,file_path FROM recordings WHERE created_at<datetime('now',?)").all('-'+VD+' days').forEach(r=>{try{fs.unlinkSync(path.join(DATA,r.file_path))}catch{}db.prepare('DELETE FROM recordings WHERE id=?').run(r.id)});clean();setInterval(clean,36e5);
app.get('/api/admin/stats',auth('admin'),(q,s)=>{const rs=db.prepare('SELECT file_path FROM recordings').all(),c=t=>db.prepare(t).get().c;let sz=0;rs.forEach(r=>{try{sz+=fs.statSync(path.join(DATA,r.file_path)).size}catch{}});
 s.json({teachers:c("SELECT COUNT(*) c FROM users WHERE role='teacher'"),exams:c('SELECT COUNT(*) c FROM exams'),attempts:c('SELECT COUNT(*) c FROM attempts'),videos:rs.length,mb:Math.round(sz/1048576),days:VD,logs:db.prepare('SELECT user,action,detail,created_at FROM logs ORDER BY id DESC LIMIT 50').all()})});
app.post('/api/admin/users/:id/password',auth('admin'),(q,s)=>{if((q.body.password||'').length<6)return bad(s,'Mật khẩu ≥ 6 ký tự');
 db.prepare("UPDATE users SET password_hash=? WHERE id=? AND role!='admin'").run(bcrypt.hashSync(q.body.password,10),q.params.id);log(q.user.username,'đặt lại mật khẩu GV',q.params.id);s.json({ok:1})});

// ---------- Lớp học (nhập Excel) + ngân hàng câu hỏi ----------
app.get('/api/classes',T,(q,s)=>s.json(db.prepare('SELECT c.id,c.name,(SELECT COUNT(*) FROM students WHERE class_id=c.id) n FROM classes c WHERE teacher_id=? ORDER BY id DESC').all(q.user.id)));
app.post('/api/classes',T,(q,s)=>{const{name,students}=q.body;if(!name||!Array.isArray(students)||!students.length)return bad(s,'Cần tên lớp và danh sách học sinh');
 const id=db.transaction(()=>{const id=db.prepare('INSERT INTO classes(teacher_id,name) VALUES(?,?)').run(q.user.id,String(name).slice(0,100)).lastInsertRowid,ins=db.prepare('INSERT OR REPLACE INTO students(class_id,code,name) VALUES(?,?,?)');
  students.slice(0,2000).forEach(x=>{const c=String(x.code||'').trim(),n=String(x.name||'').trim();if(c&&n)ins.run(id,c,n)});return id})();s.json({id})});
app.delete('/api/classes/:id',T,(q,s)=>{if(db.prepare('SELECT 1 FROM exams WHERE class_id=?').get(q.params.id))return bad(s,'Lớp này đang được dùng cho một đề thi, hãy xóa đề đó trước');db.prepare('DELETE FROM classes WHERE id=? AND teacher_id=?').run(q.params.id,q.user.id);s.json({ok:1})});
app.post('/api/exams/from-bank',T,(q,s)=>{const b=q.body,src=(b.sources||[]).map(Number).filter(id=>own(q,id));
 if(!String(b.title||'').trim()||!src.length||!b.open_at||!b.close_at||!(+b.duration_min>0))return bad(s,'Thiếu thông tin');
 let tw;try{tw=win(b)}catch(e){return bad(s,e.message)}
 let qs=db.prepare(`SELECT content,options,correct_index FROM questions WHERE exam_id IN (${src.map(()=>'?').join(',')})`).all(...src);shuf(qs);if(+b.count>0)qs=qs.slice(0,+b.count);if(!qs.length)return bad(s,'Các đề nguồn chưa có câu hỏi');
 const f=db.prepare('SELECT * FROM exams WHERE id=?').get(src[0]),code=crypto.randomBytes(4).toString('hex');
 const id=db.transaction(()=>{const id=db.prepare('INSERT INTO exams(teacher_id,title,code,duration_min,open_at,close_at,shuffle_q,shuffle_a,question_limit,show_answers,max_violations,require_id,one_per_device,class_id) VALUES(?,?,?,?,?,?,?,?,0,?,?,?,?,?)')
  .run(q.user.id,String(b.title).trim().slice(0,200),code,Math.min(600,Math.floor(+b.duration_min)),tw[0],tw[1],f.shuffle_q,f.shuffle_a,f.show_answers,f.max_violations,f.require_id,f.one_per_device,f.class_id).lastInsertRowid;
  const ins=db.prepare('INSERT INTO questions(exam_id,content,options,correct_index) VALUES(?,?,?,?)');qs.forEach(x=>ins.run(id,x.content,x.options,x.correct_index));return id})();
 log(q.user.username,'tạo đề từ ngân hàng',b.title);s.json({id,code,questions:qs.length})});

// ---------- Thông báo phòng thi, buộc nộp bài, chấm lại ----------
const notices=new Map();
app.post('/api/exams/:id/announce',T,(q,s)=>{const t=String(q.body.text||'').trim().slice(0,300);if(!own(q,q.params.id)||!t)return bad(s,'Thiếu nội dung');notices.set(+q.params.id,{id:Date.now(),text:t});log(q.user.username,'gửi thông báo',t);s.json({ok:1})});
app.get('/api/attempt/notice',att,(q,s)=>s.json({notice:notices.get(q.a.exam_id)||null,done:!!q.a.submitted_at}));
app.post('/api/attempts/:id/force-submit',T,(q,s)=>{const a=db.prepare('SELECT a.*,e.teacher_id FROM attempts a JOIN exams e ON e.id=a.exam_id WHERE a.id=?').get(q.params.id);
 if(!a||(q.user.role!=='admin'&&a.teacher_id!==q.user.id))return nf(s);finish(a);log(q.user.username,'buộc nộp bài',a.id);s.json({ok:1})});
app.post('/api/exams/:id/regrade',T,(q,s)=>{if(!own(q,q.params.id))return nf(s);
 const cs=Object.fromEntries(db.prepare('SELECT id,correct_index FROM questions WHERE exam_id=?').all(q.params.id).map(x=>[x.id,x.correct_index])),at=db.prepare('SELECT * FROM attempts WHERE exam_id=? AND submitted_at IS NOT NULL').all(q.params.id);
 at.forEach(a=>{const an=JSON.parse(a.answers),o=JSON.parse(a.q_order).filter(x=>cs[x.id]!=null);let ok=0;o.forEach(x=>{if(an[x.id]!=null&&x.p[an[x.id]]===cs[x.id])ok++});
  db.prepare('UPDATE attempts SET score=? WHERE id=?').run(Math.round(ok/Math.max(o.length,1)*1000)/100,a.id)});log(q.user.username,'chấm lại đề',q.params.id);s.json({n:at.length})});
// ===== AI soạn câu hỏi từ câu lệnh của giáo viên =====
const MAX_GEN=Math.max(1,+process.env.MAX_AI_QUESTIONS||200),GEN_TYPES=['abcd','truefalse'],jobs=new Map();
setInterval(()=>{const t=Date.now();jobs.forEach((j,k)=>{if(j.status!=='running'&&t-j.t>216e5)jobs.delete(k)})},6e5).unref(); // bản nháp được giữ 6 giờ
async function callGemini(parts,{temperature=0.2}={}){ // gọi Gemini (tự thử lại khi quá tải), trả về {text,finish}
 if(!GEMINI_API_KEY)throw E('Chưa cấu hình GEMINI_API_KEY (trong file .env hoặc biến môi trường)',500);
 const url='https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(GEMINI_MODEL)+':generateContent',
  body=JSON.stringify({contents:[{role:'user',parts}],generationConfig:{responseMimeType:'application/json',maxOutputTokens:32000,temperature}});
 let r,j;
 for(let i=0;;i++){const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),240000);
  try{r=await fetch(url,{method:'POST',signal:ctl.signal,headers:{'Content-Type':'application/json','x-goog-api-key':GEMINI_API_KEY},body});j=await r.json().catch(()=>({}))}
  catch(e){if(i>=2)throw E(e.name==='AbortError'?'AI xử lý quá lâu (>4 phút), hãy thử lại với yêu cầu nhỏ hơn':'Không kết nối được tới Gemini: '+e.message,502);r=null}
  finally{clearTimeout(tm)}
  if(r&&(r.ok||i>=2||![429,500,502,503,504].includes(r.status)))break;
  await new Promise(z=>setTimeout(z,(+process.env.AI_RETRY_MS||3000)*(i+1)))}
 if(!r.ok)throw E('Gemini lỗi '+r.status+': '+((j.error&&j.error.message)||'không rõ'),502);
 const c=j.candidates&&j.candidates[0],text=c&&c.content&&c.content.parts?c.content.parts.filter(p=>p.text&&!p.thought).map(p=>p.text).join(''):'';
 if(!text)throw E('Gemini không trả về nội dung'+(j.promptFeedback&&j.promptFeedback.blockReason?' (bị chặn: '+j.promptFeedback.blockReason+')':c&&c.finishReason?' ('+c.finishReason+')':''),502);
 return{text,finish:c&&c.finishReason}}
async function parseCommand(cmd){ // câu lệnh tự nhiên -> {parts:[{type,count}],subject,grade,topic,difficulty,title}
 const{text}=await callGemini([{text:'Bạn là trợ lý cho giáo viên. Phân tích câu lệnh bên dưới và chỉ trả về MỘT đối tượng JSON dạng {"parts":[{"type":"abcd" hoặc "truefalse","count":số nguyên}],"subject":"môn học","grade":"lớp/khối, ví dụ 12, hoặc rỗng","topic":"chủ đề/chương, hoặc rỗng","difficulty":"nhận biết|thông hiểu|vận dụng|hỗn hợp","title":"tên đề gợi ý ngắn gọn"}. Quy tắc: "ABCD", "4 đáp án", "trắc nghiệm" => abcd; "đúng sai", "Đ/S" => truefalse; nếu yêu cầu nhiều dạng cùng lúc thì tách thành nhiều phần tử trong "parts"; không nêu số câu thì count=10; không nêu dạng thì abcd; không nêu mức độ thì "hỗn hợp"; không nêu môn thì subject="Kiến thức chung".\nCâu lệnh: """'+cmd.replace(/"""/g,'"')+'"""'}],{temperature:0.1});
 let o;try{o=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1))}catch{throw E('AI chưa hiểu câu lệnh, hãy viết rõ hơn (ví dụ: Tạo 20 câu ABCD môn Toán lớp 12)')}
 const parts=(Array.isArray(o.parts)?o.parts:[]).filter(p=>p&&GEN_TYPES.includes(p.type)&&Number.isFinite(+p.count)&&+p.count>=1).map(p=>({type:p.type,count:Math.floor(+p.count)}));
 if(!parts.length)throw E('Không xác định được số câu hoặc dạng câu hỏi, hãy viết rõ hơn (ví dụ: Tạo 20 câu ABCD môn Toán lớp 12)');
 const total=parts.reduce((a,p)=>a+p.count,0);if(total>MAX_GEN)throw E('Mỗi lần chỉ soạn tối đa '+MAX_GEN+' câu, hãy chia nhỏ yêu cầu');
 const t=(v,n)=>String(v||'').trim().slice(0,n);
 return{parts,total,subject:t(o.subject,80)||'Kiến thức chung',grade:t(o.grade,20),topic:t(o.topic,200),difficulty:t(o.difficulty,20)||'hỗn hợp',title:t(o.title,150)}}
const keyOf=v=>String(v).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim().slice(0,70),stripOpt=o=>fixTex(String(o)).replace(/^\s*[A-Da-d][\.\):]\s+/,'').trim();
function normQ(x,type){ // chuẩn hóa + kiểm tra 1 câu AI soạn; trả null nếu không hợp lệ
 if(!x||!String(x.content||'').trim())return null;
 const content=fixTex(String(x.content)).trim().slice(0,3000),explanation=x.explanation?fixTex(String(x.explanation)).trim().slice(0,1500):'';
 if(type==='truefalse'){let a=x.answer;if(typeof a==='string')a=/^(đúng|true|đ)$/i.test(a.trim());else if(typeof a!=='boolean'){if(x.correct===0||x.correct===1)a=x.correct===0;else return null}
  return{content,options:['Đúng','Sai'],correct:a?0:1,explanation}}
 if(!Array.isArray(x.options)||x.options.length!==4||!Number.isInteger(x.correct)||x.correct<0||x.correct>3)return null;
 let options=x.options.map(stripOpt),correct=x.correct;if(options.some(o=>!o)||new Set(options.map(keyOf)).size<4)return null;
 if(!options.some(o=>/tất cả|cả\s.+\s(và|đều)|đáp án\s+[a-d]|các đáp án/i.test(o))){const idx=shuf([0,1,2,3]);options=idx.map(i=>options[i]);correct=idx.indexOf(x.correct)} // trộn để đáp án đúng phân bố đều A-D
 return{content,options:options.map(o=>o.slice(0,500)),correct,explanation}}
const GEN_RULES='Yêu cầu bắt buộc: nội dung chính xác, đúng chương trình Việt Nam, mỗi câu CHỈ MỘT đáp án đúng; không lặp ý; không dùng đáp án kiểu "tất cả các đáp án trên" hay "cả A và B"; công thức toán viết LaTeX trong $...$ (trong JSON phải viết đôi dấu gạch chéo ngược, ví dụ \\\\frac); không đánh số câu và không ghi tiền tố A. B. C. D. trong đáp án; "explanation" là lời giải ngắn gọn 1-2 câu. Chỉ trả về mảng JSON.';
function genPrompt(sp,type,n,seen){
 const ctx='Bạn là giáo viên giàu kinh nghiệm. Môn '+sp.subject+(sp.grade?', lớp '+sp.grade:'')+(sp.topic?', chủ đề: '+sp.topic:'')+'; mức độ: '+sp.difficulty+'.\n',
  form=type==='abcd'?'Soạn đúng '+n+' câu trắc nghiệm 4 lựa chọn. Mỗi câu có dạng {"content":"...","options":["...","...","...","..."],"correct":chỉ số đáp án đúng từ 0 đến 3,"explanation":"..."}.'
   :'Soạn đúng '+n+' câu Đúng/Sai: mỗi câu là một phát biểu rõ ràng để học sinh xác định đúng hay sai, khoảng một nửa số câu đúng và một nửa số câu sai. Mỗi câu có dạng {"content":"phát biểu","answer":true hoặc false,"explanation":"..."}.';
 return ctx+form+'\n'+GEN_RULES+(seen.length?'\nCác câu đã có, tuyệt đối không trùng ý:\n- '+seen.slice(-40).join('\n- '):'')}
async function genBatch(sp,type,n,seen){const{text,finish}=await callGemini([{text:genPrompt(sp,type,n,seen)}],{temperature:0.8});
 try{return parseJsonArr(text)}catch{throw E('Không đọc được kết quả AI'+(finish==='MAX_TOKENS'?' (phản hồi quá dài)':''),502)}}
function saveGen(user,sp,dest,qs){return db.transaction(()=>{let id,code,title;
 if(dest.exam){id=dest.exam.id;code=dest.exam.code;title=dest.exam.title}
 else{code=crypto.randomBytes(4).toString('hex');title=dest.title||sp.title||('Đề '+sp.subject+(sp.grade?' lớp '+sp.grade:''));
  id=db.prepare('INSERT INTO exams(teacher_id,title,code,duration_min,open_at,close_at,shuffle_q,shuffle_a,question_limit,show_answers,max_violations,require_id,one_per_device) VALUES(?,?,?,?,?,?,1,1,0,1,3,0,1)')
   .run(user.id,title,code,dest.duration||Math.min(180,Math.max(10,Math.round(qs.length*1.2))),dest.tw[0],dest.tw[1]).lastInsertRowid}
 const ins=db.prepare('INSERT INTO questions(exam_id,content,options,correct_index,explanation) VALUES(?,?,?,?,?)');
 qs.forEach(x=>ins.run(id,x.content,JSON.stringify(x.options),x.correct,x.explanation||''));return{id,code,title}})()}
async function runGen(job,sp){const seen=[],keys=new Set(),out=[];
 try{for(const p of sp.parts){let got=0;
   for(let t=0,mt=Math.ceil(p.count/20)+2;got<p.count&&t<mt;t++){ // mỗi đợt tối đa 20 câu, bù thêm nếu thiếu/trùng
    for(const x of await genBatch(sp,p.type,Math.min(20,p.count-got),seen)){const q=normQ(x,p.type),k=q&&keyOf(q.content);
     if(!q||keys.has(k))continue;keys.add(k);seen.push(q.content.slice(0,80));out.push(q);job.done=out.length;if(++got>=p.count)break}}}}
 catch(e){if(!out.length)throw e;job.warn='AI bị gián đoạn nên chỉ soạn được '+out.length+'/'+sp.total+' câu ('+e.message+').'}
 if(!out.length)throw E('AI không soạn được câu hỏi nào, hãy thử lại');
 if(out.length<sp.total&&!job.warn)job.warn='AI chỉ soạn được '+out.length+'/'+sp.total+' câu (câu trùng hoặc không hợp lệ đã bị loại). Bạn có thể bấm soạn thêm.';
 Object.assign(job,{status:'done',t:Date.now(),questions:out})} // chưa lưu: chờ giáo viên chọn câu
// --- routes ---
app.post('/api/ai/generate',T,h(async(q,s)=>{const b=q.body,cmd=String(b.command||'').trim().slice(0,1000);
 if(cmd.length<5)return bad(s,'Hãy nhập câu lệnh, ví dụ: Tạo 20 câu hỏi ABCD môn Toán lớp 12 về hàm số');
 if(!GEMINI_API_KEY)return bad(s,'Chưa cấu hình GEMINI_API_KEY',500);
 for(const j of jobs.values())if(j.user===q.user.id&&j.status==='running')return bad(s,'Bạn đang có một yêu cầu AI chạy dở, vui lòng đợi xong',429);
 let dest;if(b.exam_id){const e=own(q,b.exam_id);if(!e)return nf(s);dest={exam:e}}
 else dest={tw:b.open_at&&b.close_at?win(b):[new Date().toISOString(),new Date(Date.now()+7*864e5).toISOString()],duration:+b.duration_min>0?Math.min(600,Math.floor(+b.duration_min)):0,title:String(b.title||'').trim().slice(0,200)};
 const sp=await parseCommand(cmd),job={id:crypto.randomBytes(6).toString('hex'),user:q.user.id,t:Date.now(),status:'running',done:0,total:sp.total,spec:sp};
 job.dest=dest;job.title=dest.exam?dest.exam.title:(dest.title||sp.title||('Đề '+sp.subject+(sp.grade?' lớp '+sp.grade:'')));
 jobs.forEach((j,k)=>{if(j.user===q.user.id)jobs.delete(k)}); // bản nháp mới thay bản nháp cũ
 jobs.set(job.id,job);runGen(job,sp).catch(e=>{job.status='error';job.error=e.message;console.error('AI gen:',e.message)});
 s.json({id:job.id,total:sp.total,spec:sp})}));
const myJob=q=>{const j=jobs.get(q.params.id);return j&&j.user===q.user.id?j:null},gone=s=>bad(s,'Bản nháp không còn (đã hết hạn hoặc máy chủ khởi động lại), hãy soạn lại',404);
app.get('/api/ai/draft',T,(q,s)=>{const j=[...jobs.values()].find(j=>j.user===q.user.id&&!j.saved&&j.status!=='error');s.json({id:j?j.id:null})});
app.get('/api/ai/generate/:id',T,(q,s)=>{const j=myJob(q);if(!j)return gone(s);
 const{status,done,total,error,warn,title,saved,questions}=j;s.json({status,done,total,error,warn,title,saved,existing:!!j.dest.exam,questions:status==='done'?questions:undefined})});
// giáo viên chọn câu nào thì mới lưu câu đó (picked = vị trí các câu trong bản nháp)
app.post('/api/ai/generate/:id/save',T,h((q,s)=>{const j=myJob(q);if(!j)return gone(s);
 if(j.status!=='done')return bad(s,'AI chưa soạn xong',409);if(j.saved)return bad(s,'Bản nháp này đã được lưu rồi',409);
 const p=Array.isArray(q.body.picked)?[...new Set(q.body.picked)].filter(i=>Number.isInteger(i)&&i>=0&&i<j.questions.length).sort((a,b)=>a-b):[];
 if(!p.length)return bad(s,'Hãy chọn ít nhất 1 câu');
 let dest=j.dest;if(dest.exam){const e=own(q,dest.exam.id);if(!e)return bad(s,'Đề thi đã chọn không còn nữa',404);dest={exam:e}}
 const r=saveGen(q.user,j.spec,dest,p.map(i=>j.questions[i]));j.saved=true;log(q.user.username,'AI soạn câu hỏi',p.length+'/'+j.questions.length+' câu · '+r.title);
 s.json({exam_id:r.id,code:r.code,title:r.title,added:p.length,created:!dest.exam})}));
app.delete('/api/ai/generate/:id',T,(q,s)=>{const j=myJob(q);if(j&&j.status!=='running')jobs.delete(j.id);s.json({ok:1})});
app.use('/api',(q,s)=>bad(s,'Không tìm thấy',404));
app.use((e,q,s,n)=>{if(s.headersSent)return n(e);const big=e.code==='LIMIT_FILE_SIZE'||e.type==='entity.too.large';if(!e.status&&!big)console.error(e);
 s.status(big?413:e.status||500).json({error:big?'File/dữ liệu gửi lên quá lớn':e.type==='entity.parse.failed'?'Dữ liệu gửi lên không hợp lệ':e.message||'Lỗi máy chủ'})});
process.on('unhandledRejection',e=>console.error('unhandledRejection',e));
app.listen(PORT,()=>console.log('ExamPro chạy tại http://localhost:'+PORT+' | dữ liệu lưu ở: '+DATA));
