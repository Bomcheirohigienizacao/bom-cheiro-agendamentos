require("dotenv").config();
const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const fs = require("fs");
const path = require("path");

const app = express();
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
});
const PORT = process.env.PORT || 3000;

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "200kb" }));
app.use(express.urlencoded({ extended: false }));
app.set("trust proxy", 1);

app.use(session({
  store: new PgSession({ pool, tableName: "user_sessions", createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || "development-only-change-this-secret",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 60 * 60 * 1000
  }
}));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const requireAuth = (req, res, next) => req.session && req.session.user ? next() : res.status(401).json({ error: "Faça login para continuar." });
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const money = n => Number(n || 0);

app.get("/api/health", asyncRoute(async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({ ok: true });
}));

app.post("/api/login", loginLimiter, asyncRoute(async (req, res) => {
  const { username, password } = req.body || {};
  const expectedUser = process.env.ADMIN_USER;
  const expectedPassword = process.env.ADMIN_PASSWORD;
  if (!expectedUser || !expectedPassword) return res.status(503).json({ error: "Configure ADMIN_USER e ADMIN_PASSWORD nas variáveis de ambiente." });
  const ok = username === expectedUser && typeof password === "string" &&
    await bcrypt.compare(password, await bcrypt.hash(expectedPassword, 10));
  // Comparação direta do segredo configurado; o hash acima evita armazená-lo em texto no código.
  if (!ok) return res.status(401).json({ error: "Usuário ou senha inválidos." });
  req.session.user = { username };
  res.json({ ok: true, username });
}));

app.post("/api/logout", requireAuth, (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get("/api/me", (req, res) => res.json({ authenticated: !!(req.session && req.session.user), username: req.session?.user?.username || null }));

app.use("/api", requireAuth);

app.get("/api/teams", asyncRoute(async (_req, res) => {
  const r = await pool.query("SELECT id,name FROM teams WHERE active=true ORDER BY id");
  res.json(r.rows);
}));

app.get("/api/customers", asyncRoute(async (req, res) => {
  const q = `%${String(req.query.q || "").trim()}%`;
  const r = await pool.query(
    `SELECT c.*, COUNT(a.id)::int AS service_count
     FROM customers c LEFT JOIN appointments a ON a.customer_id=c.id
     WHERE c.name ILIKE $1 OR c.phone ILIKE $1
     GROUP BY c.id ORDER BY c.name LIMIT 300`, [q]);
  res.json(r.rows);
}));

app.post("/api/customers", asyncRoute(async (req, res) => {
  const { name, phone, email, address, neighborhood, notes } = req.body || {};
  if (!String(name || "").trim() || !String(phone || "").trim()) return res.status(400).json({ error: "Nome e telefone são obrigatórios." });
  const r = await pool.query(
    `INSERT INTO customers(name,phone,email,address,neighborhood,notes)
     VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
    [name.trim(), phone.trim(), email || null, address || null, neighborhood || null, notes || null]);
  res.status(201).json(r.rows[0]);
}));

app.put("/api/customers/:id", asyncRoute(async (req, res) => {
  const { name, phone, email, address, neighborhood, notes } = req.body || {};
  if (!String(name || "").trim() || !String(phone || "").trim()) return res.status(400).json({ error: "Nome e telefone são obrigatórios." });
  const r = await pool.query(
    `UPDATE customers SET name=$1,phone=$2,email=$3,address=$4,neighborhood=$5,notes=$6 WHERE id=$7 RETURNING *`,
    [name.trim(), phone.trim(), email || null, address || null, neighborhood || null, notes || null, req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: "Cliente não encontrado." });
  res.json(r.rows[0]);
}));

app.get("/api/appointments", asyncRoute(async (req, res) => {
  const from = validDate(req.query.from) ? req.query.from : "2000-01-01";
  const to = validDate(req.query.to) ? req.query.to : "2100-12-31";
  const r = await pool.query(
    `SELECT a.*, c.name AS customer_name, c.phone AS customer_phone, t.name AS team_name
     FROM appointments a JOIN customers c ON c.id=a.customer_id
     LEFT JOIN teams t ON t.id=a.team_id
     WHERE a.appointment_date BETWEEN $1 AND $2
     ORDER BY a.appointment_date,a.start_time`, [from,to]);
  res.json(r.rows);
}));

app.post("/api/appointments", asyncRoute(async (req, res) => {
  const a = req.body || {};
  if (!a.customer_id || !a.service || !validDate(a.appointment_date) || !a.start_time) return res.status(400).json({ error: "Cliente, serviço, data e horário são obrigatórios." });
  const r = await pool.query(
    `INSERT INTO appointments(customer_id,team_id,service,appointment_date,start_time,end_time,address,status,estimated_value,notes,return_date)
     VALUES($1,$2,$3,$4,$5,$6,$7,'solicitado',$8,$9,$10) RETURNING *`,
    [a.customer_id, a.team_id || null, a.service, a.appointment_date, a.start_time, a.end_time || null, a.address || null, money(a.estimated_value), a.notes || null, validDate(a.return_date) ? a.return_date : null]);
  res.status(201).json(r.rows[0]);
}));

app.patch("/api/appointments/:id", asyncRoute(async (req, res) => {
  const allowed = ["solicitado","confirmado","em_andamento","concluido","cancelado"];
  const { status, team_id, notes, return_date } = req.body || {};
  if (status && !allowed.includes(status)) return res.status(400).json({ error: "Status inválido." });
  const r = await pool.query(
    `UPDATE appointments SET
       status=COALESCE($1,status),
       team_id=COALESCE($2,team_id),
       notes=COALESCE($3,notes),
       return_date=COALESCE($4,return_date)
     WHERE id=$5 RETURNING *`,
    [status || null, team_id || null, notes ?? null, validDate(return_date) ? return_date : null, req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: "Agendamento não encontrado." });
  res.json(r.rows[0]);
}));

app.get("/api/transactions", asyncRoute(async (req, res) => {
  const r = await pool.query(
    `SELECT tr.*, c.name AS customer_name
     FROM transactions tr LEFT JOIN appointments a ON a.id=tr.appointment_id
     LEFT JOIN customers c ON c.id=a.customer_id
     ORDER BY tr.transaction_date DESC,tr.id DESC LIMIT 500`);
  res.json(r.rows);
}));

app.post("/api/transactions", asyncRoute(async (req, res) => {
  const t = req.body || {};
  if (!t.description || !["receita","despesa"].includes(t.kind) || !(money(t.amount) > 0) || !validDate(t.transaction_date)) return res.status(400).json({ error: "Informe descrição, tipo, valor positivo e data válida." });
  const r = await pool.query(
    `INSERT INTO transactions(appointment_id,description,kind,amount,transaction_date,payment_method,paid,notes)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [t.appointment_id || null, t.description, t.kind, money(t.amount), t.transaction_date, t.payment_method || null, !!t.paid, t.notes || null]);
  res.status(201).json(r.rows[0]);
}));

app.get("/api/dashboard", asyncRoute(async (_req, res) => {
  const [today, totals, counts] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total FROM appointments WHERE appointment_date=CURRENT_DATE AND status <> 'cancelado'`),
    pool.query(`SELECT
      COALESCE(SUM(amount) FILTER(WHERE kind='receita' AND paid=true),0) AS receitas,
      COALESCE(SUM(amount) FILTER(WHERE kind='despesa' AND paid=true),0) AS despesas
      FROM transactions WHERE date_trunc('month',transaction_date)=date_trunc('month',CURRENT_DATE)`),
    pool.query(`SELECT
      COUNT(*) FILTER(WHERE status='solicitado')::int AS solicitados,
      COUNT(*) FILTER(WHERE status='confirmado')::int AS confirmados,
      COUNT(*) FILTER(WHERE status='concluido')::int AS concluidos
      FROM appointments WHERE appointment_date >= CURRENT_DATE`)
  ]);
  res.json({ today: today.rows[0].total, ...totals.rows[0], ...counts.rows[0] });
}));

app.get("/api/reminders", asyncRoute(async (_req, res) => {
  const r = await pool.query(
    `SELECT a.id,a.return_date,a.service,c.name,c.phone
     FROM appointments a JOIN customers c ON c.id=a.customer_id
     WHERE a.return_date IS NOT NULL AND a.return_date <= CURRENT_DATE + INTERVAL '30 days'
       AND a.return_date >= CURRENT_DATE AND a.status <> 'cancelado'
     ORDER BY a.return_date LIMIT 200`);
  res.json(r.rows);
}));

app.use(express.static(path.join(__dirname, "public")));
app.get("*", (_req,res) => res.sendFile(path.join(__dirname,"public","index.html")));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Erro interno. Verifique os logs da aplicação." });
});

async function start() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL não configurada.");
  const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await pool.query(schema);
  app.listen(PORT, () => console.log(`Bom Cheiro rodando na porta ${PORT}`));
}
start().catch(err => { console.error(err); process.exit(1); });
