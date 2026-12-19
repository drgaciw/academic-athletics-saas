const guide = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Portal guide | Athletic Academics Hub</title>
<style>
body{margin:auto;padding:6vh 6vw;max-width:46rem;font:1.1rem/1.6 system-ui;color:#14283c;background:#f5f8fa}
header{border-top:6px solid #007669;padding-top:1rem;color:#006356;font-weight:700}
h1{font-size:clamp(2rem,6vw,3.5rem);line-height:1.1}h2{font-size:1.35rem;margin:0}
section{padding:1.25rem 0;border-top:1px solid #bccbd2}p{margin:.5rem 0}a{color:#005c55;font-weight:650}
</style></head><body>
<header>Athletic Academics Hub</header>
<main><h1>Portal guide</h1>
<section><h2>Student-athletes</h2>
<p>Use your school account to sign in. Open your dashboard to review academic tasks and your schedule.</p>
<a href="https://academic-athletics-saas.vercel.app/student">Open the student portal</a></section>
<section><h2>Staff and administrators</h2>
<p>Use your assigned staff account to view student records and programs. Access depends on your role.</p>
<a href="https://academic-athletics-saas.vercel.app/admin">Open the admin portal</a></section>
<section><h2>Trouble signing in?</h2>
<p>Check that you selected your school account. If you see an access denied message, ask your program administrator to verify your role. Never send a password or a student record in a support message.</p></section>
</main></body></html>`

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).end()
  }
  if (req.query.health === '1') {
    return res.status(200).json({ zone: 'docs', status: 'healthy', timestamp: new Date().toISOString() })
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  return res.status(200).send(guide)
}
