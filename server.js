const path = require('path');
const Fastify = require('fastify');
const multipart = require('@fastify/multipart');
const fastifyStatic = require('fastify-static');
const XLSX = require('xlsx');
const { parse } = require('csv-parse/sync');
const { createClient } = require('@supabase/supabase-js');

const app = Fastify({ logger: false });
const PORT = process.env.PORT || 3000;

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.warn('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Add them in Render Environment.');
}

const supabase = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  : null;

const DEFAULT_DATA = {
  fileName: 'default-sample-data',
  uploadedAt: null,
  links: [
    'https://example.com/location-1',
    'https://example.com/location-2',
    'https://example.com/location-3'
  ],
  texts: [
    'Example text suggestion one.',
    'Example text suggestion two.',
    'Example text suggestion three.'
  ]
};

async function getActiveData() {
  if (!supabase) return DEFAULT_DATA;

  const { data, error } = await supabase
    .from('active_uploads')
    .select('file_name, uploaded_at, links, texts')
    .eq('active', true)
    .order('uploaded_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('Supabase active upload error:', error.message);
    return DEFAULT_DATA;
  }

  if (data && Array.isArray(data.links) && Array.isArray(data.texts)) {
    return {
      fileName: data.file_name,
      uploadedAt: data.uploaded_at,
      links: data.links,
      texts: data.texts
    };
  }

  return DEFAULT_DATA;
}

function randomFrom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function parseRows(buffer, fileName) {
  const ext = path.extname(fileName).toLowerCase();
  let rows = [];

  if (ext === '.xlsx' || ext === '.xls') {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  } else {
    const text = buffer.toString('utf8');
    rows = parse(text, { relax_column_count: true, skip_empty_lines: true });
  }

  const links = [];
  const texts = [];

  for (const row of rows) {
    const values = row.map(v => String(v || '').trim()).filter(Boolean);
    for (const value of values) {
      if (/^https?:\/\//i.test(value)) links.push(value);
      else if (value.length > 2) texts.push(value);
    }
  }

  return { links: [...new Set(links)], texts: [...new Set(texts)] };
}

app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
app.register(fastifyStatic, { root: path.join(__dirname, 'public'), prefix: '/' });

app.get('/api/active-data', async () => {
  const data = await getActiveData();
  return {
    fileName: data.fileName,
    uploadedAt: data.uploadedAt,
    linkCount: data.links.length,
    textCount: data.texts.length,
    usingDefault: !data.uploadedAt
  };
});

app.get('/api/random', async (req) => {
  const user = String(req.query.user || 'user');
  const data = await getActiveData();

  return {
    user,
    link: randomFrom(data.links),
    text: randomFrom(data.texts),
    fileName: data.fileName
  };
});

app.post('/api/upload', async (req, reply) => {
  if (!supabase) {
    return reply.code(500).send({ error: 'Supabase is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.' });
  }

  const file = await req.file();
  if (!file) return reply.code(400).send({ error: 'No file uploaded.' });

  const buffer = await file.toBuffer();
  const parsed = parseRows(buffer, file.filename);

  if (!parsed.links.length || !parsed.texts.length) {
    return reply.code(400).send({ error: 'File must include at least one URL and one text suggestion.' });
  }

  const { error: deactivateError } = await supabase
    .from('active_uploads')
    .update({ active: false })
    .eq('active', true);

  if (deactivateError) {
    return reply.code(500).send({ error: deactivateError.message });
  }

  const { data, error } = await supabase
    .from('active_uploads')
    .insert({
      file_name: file.filename,
      links: parsed.links,
      texts: parsed.texts,
      active: true
    })
    .select()
    .single();

  if (error) {
    return reply.code(500).send({ error: error.message });
  }

  return {
    success: true,
    message: 'File saved in Supabase and active until replaced.',
    fileName: data.file_name,
    linkCount: parsed.links.length,
    textCount: parsed.texts.length
  };
});

app.post('/api/mark-done', async (req, reply) => {
  if (!supabase) {
    return reply.code(500).send({ error: 'Supabase is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.' });
  }

  const { user = 'user', link = '', text = '' } = req.body || {};

  const { error } = await supabase
    .from('progress_items')
    .insert({
      user_name: user,
      link,
      text
    });

  if (error) {
    return reply.code(500).send({ error: error.message });
  }

  const { count, error: countError } = await supabase
    .from('progress_items')
    .select('*', { count: 'exact', head: true })
    .eq('user_name', user);

  if (countError) {
    return reply.code(500).send({ error: countError.message });
  }

  return { success: true, user, count };
});

app.get('/api/progress', async () => {
  if (!supabase) return { users: {} };

  const { data, error } = await supabase
    .from('progress_items')
    .select('user_name, link, text, done_at')
    .order('done_at', { ascending: false })
    .limit(1000);

  if (error) {
    console.error('Supabase progress error:', error.message);
    return { users: {} };
  }

  const users = {};
  for (const item of data || []) {
    const user = item.user_name || 'user';
    if (!users[user]) users[user] = { count: 0, items: [] };
    users[user].count += 1;
    if (users[user].items.length < 200) {
      users[user].items.push({
        link: item.link,
        text: item.text,
        doneAt: item.done_at
      });
    }
  }

  return { users };
});

app.listen({ port: PORT, host: '0.0.0.0' }, () => {
  console.log(`App running on http://localhost:${PORT}`);
});
