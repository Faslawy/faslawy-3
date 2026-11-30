# Faslawy 3 — منصة إدارة الدروس والسناتر التعليمية

نسخة مستقلة باللغة العربية (RTL) لإدارة مالك المنصة والمدرسين والطلاب: الموافقات والحسابات والحدود والمدد، تسجيل الحضور بكروت QR أو الكود الرقمي، المجموعات والمواعيد، المصروفات والمدفوعات، الامتحانات والدرجات، وصلاحيات المساعدين الدقيقة. لكل طالب هوية دخول مستقلة مع عزل بياناته عن بقية الطلاب. لا تتضمن Faslawy 3 الواجبات المنزلية.

---

## 1. المتطلبات الأساسية قبل التشغيل

- **Node.js 20+** (مع `npm`)
- للتشغيل مع قاعدة بيانات خارجية لاحقًا: حساب **Supabase** مجاني (PostgreSQL + Auth + Storage) وحساب **GitHub** مجاني.

> **ملاحظة:** يعمل المشروع مباشرة الآن بقاعدة بيانات SQLite محلية (`better-sqlite3`) داخل بيئة التطوير لتشغيل جميع الوظائف والاختبارات فورًا دون الحاجة لأي اشتراك مدفوع أو إعداد خارجي.

---

## 2. التشغيل المحلي داخل الكمبيوتر أو الخادم

1. انسخ ملف المتغيرات النموذجي:
   ```bash
   cp .env.example .env
   ```
2. ثبّت الحزم البرمجية:
   ```bash
   npm install
   ```
3. شغّل الخادم والواجهة معًا:
   ```bash
   npm run dev
   ```
4. افتح المتصفح على `http://localhost:3000`.
5. عند أول تشغيل (عندما تكون قاعدة البيانات فارغة)، افتح صفحة **تسجيل الدخول** لتظهر شاشة **تأسيس حساب مالك المنصة الأول** لمرة واحدة فقط.

---

## 3. بيانات الاختبار المعزولة والاختبارات التلقائية

- **تشغيل حزمة اختبارات الأمان والصلاحيات والعمليات الأساسية:**
  ```bash
  npm test
  ```
  يستخدم الاختبار قاعدة بيانات مؤقتة معزولة تمامًا ولا يلمس بيانات التشغيل الفعلية.

- **توليد بيانات اختبار محلية (اختياري للتجربة فقط):**
  ```bash
  npx tsx scripts/seed-local-test.ts
  ```
  ينشئ حسابات تجريبية محلية معزولة:
  - المالك: `owner@faslawy.local` / `Owner1234!`
  - المعلم: `teacher@faslawy.local` / `Teacher1234!`
  - المساعد: `assistant@faslawy.local` / `Assist1234!`
  - ولي الأمر: `parent@faslawy.local` / `Parent1234!`

---

## 4. خطوات ربط المشروع بقاعدة بيانات Supabase جديدة تمامًا

لا يتضمن المشروع أي اتصال بقاعدة بيانات قديمة. لربطه بمشروع Supabase جديد:

1. أنشئ مشروعًا جديدًا من لوحة تحكم [Supabase](https://supabase.com).
2. من **SQL Editor** داخل مشروع Supabase الجديد، نفّذ الملفات بالترتيب التالي:
   1. `supabase/migrations/001_schema.sql` (إنشاء الجداول والعلاقات والفهارس والقيود)
   2. `supabase/migrations/002_rls_policies.sql` (تفعيل سياسات RLS لعزل بيانات كل معلم وصلاحيات المالك والمساعد وولي الأمر)
   3. `supabase/migrations/003_functions_rpc.sql` (الدوال الذرية لمنع تجاوز حدود الباقات ومزامنة الحضور وعكس المدفوعات)
   4. `supabase/migrations/004_portal_invite_atomic.sql`
   5. `supabase/migrations/005_redeem_invite_execute_privilege.sql`
   6. `supabase/migrations/006_redeem_invite_revoke_public.sql`
   7. `supabase/migrations/007_faslawy3_student_accounts_no_homework.sql` (هوية الطالب، عزل القراءة الذاتية، وإخراج الواجبات)
   8. `supabase/storage_policies.sql` (سياسات حاوية `card-templates` الخاصة بقوالب الكروت)
   9. *(اختياري في بيئة التجربة فقط)* `supabase/seed_test_only.sql` — **لا تشغّله في الإنتاج**.
3. من **Project Settings → API** انسخ القيم التالية وضعها في ملف `.env` (أو Secrets في منصة الاستضافة):
   - `VITE_SUPABASE_URL` (رابط المشروع العام)
   - `VITE_SUPABASE_ANON_KEY` (المفتاح العام `anon` فقط)
   - `SUPABASE_SERVICE_ROLE_KEY` (مفتاح الخادم السري — يُستخدم على الخادم فقط ولا يُوضع أبدًا في كود الواجهة)
   - `FASLAWY_SESSION_SECRET` (نص عشوائي طويل لتوقيع جلسات الخادم)

---

## 5. مستودع GitHub

المستودع الخاص الرسمي لهذه النسخة هو: <https://github.com/Faslawy/faslawy-3>.
لا ترفع ملف `.env` أبدًا (محمي تلقائيًا داخل `.gitignore`).

لرفع تحديثات جديدة:
   ```bash
   git add .
   git commit -m "Describe the change"
   git push origin master
   ```

---

## 6. بناء نسخة الإنتاج وتجهيز حزمة ZIP

- لبناء التطبيق للإنتاج:
  ```bash
  npm run build
  npm start
  ```
- لإعادة توليد حزمة ZIP النظيفة (`public/faslawy-complete-package.zip`):
  ```bash
  npm run package
  ```
