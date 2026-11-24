# แอปบริหารจัดการระบบทดสอบวัดผลการเรียนออนไลน์ (สำหรับครูผู้สอน — PWA)

แอปพลิเคชันแบบ **Progressive Web App (PWA)** แยกเฉพาะสำหรับครูผู้สอน โรงเรียนแม่ต๋ำตาดควันวิทยาคม เชื่อมต่อฐานข้อมูล Supabase (`mpkmxhxvcoowemjfdhcu`) เดิม โดยอัปเดตเวอร์ชันใหม่อัตโนมัติเมื่อเปิดใช้งาน

## ความสามารถหลัก
1. **อนุมัติเปิด-ปิดชุดสอบ (`ม.1–ม.3`):** สลับเปิด/ปิดรายชุดและแบบกลุ่ม, ตั้งเวลาสอบ, จำนวนข้อ, จำนวนครั้งที่สอบซ้ำ (`max_attempts`), ห้องที่อนุญาต, PIN เข้าห้องสอบ, การสุ่มข้อ/ช้อยส์ และเปิด/ปิดเฉลย
2. **มอนิเตอร์สด & รายงานผลคะแนนทั้งชั้น:** ติดตามผู้กำลังสอบแบบ Realtime, ดูคะแนนรายระดับชั้น/รายชุดสอบ/รายห้อง เรียง **ชาย → หญิง → รหัสนักเรียน**, Export CSV (UTF-8 BOM), และดูสรุปคะแนนพัฒนาการ Pre-test vs Post-test (Gain Score)
3. **คลังข้อสอบ & เฉลยลับ:** ค้นหาโจทย์และกรองตามระดับชั้น/ตัวชี้วัด

## การรันและติดตั้งเป็นแอป
- **รันบนเครื่อง (Local):**
  ```bash
  cp .env.example .env.local
  # ใส่ VITE_SUPABASE_URL และ VITE_SUPABASE_PUBLISHABLE_KEY
  npm install
  npm run dev
  ```
- **ติดตั้งลง PC (Windows Edge / Chrome):** เปิดลิงก์เว็บแอป → กดปุ่ม **ติดตั้งแอป (Install App)** บนแถบ Address Bar หรือปุ่ม `ติดตั้งแอปลงเครื่อง` ในแอป
- **ติดตั้งลงมือถือ (Android / iPhone / iPad):** เปิดผ่าน Chrome/Safari → กด **เพิ่มลงหน้าจอหลัก / Add to Home Screen**

## การ Deploy ขึ้น GitHub Pages
1. สร้าง Repository ใหม่บน GitHub (เช่น `kimman130gh/maetamwit-onet-teacher`) แล้ว push สาขา `main`
2. ตั้งค่า GitHub Secrets 2 ตัวใน **Settings > Secrets and variables > Actions**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
3. เปิด **Settings > Pages** → Source = **GitHub Actions**
