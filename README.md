# Massage Platform

แพลตฟอร์ม SaaS สำหรับธุรกิจร้านนวด รองรับหลายร้านและหลายสาขาต่อร้าน ใช้ฐานข้อมูล PostgreSQL แยกต่อ tenant

## โครงสร้าง

| โฟลเดอร์ | หน้าที่ |
| --- | --- |
| `WebApi/` | ASP.NET Core Web API บน .NET 10 |
| `WebClient/` | Angular 22 สำหรับจัดการงานภายในร้าน |
| `AdminClient/` | Angular 22 สำหรับผู้ดูแลแพลตฟอร์ม |

## ตั้งค่า API สำหรับ development

PostgreSQL ต้องทำงานอยู่ และ platform catalog database ต้องสร้างไว้ก่อนเริ่ม API บัญชีที่ใช้ใน `TenantDatabase:AdminConnectionString` ต้อง provision tenant databases และรัน migrations ได้

ไฟล์ `WebApi\MassagePlatform.WebApi\appsettings.Development.json` ถูก ignore โดย Git แล้ว เพื่อใช้เก็บค่าพัฒนาบนเครื่องนี้โดยไม่ commit ลง repository เติมค่าเฉพาะในไฟล์ local นี้ ห้ามส่ง connection string, password, signing key หรือ password hash ผ่านแชต:

ถ้านำค่าจาก config ของ web02 มาเป็นต้นทาง ให้ map `ConnectionStrings:Catalog` ไปเป็น `ConnectionStrings:Platform` แต่ใช้ฐานข้อมูล catalog แยกของ web05 ชื่อ `massage_platform` (อย่าใช้ `restaurantos_catalog` ร่วมกัน); map `Tenancy:AdminConnection` ไปเป็น `TenantDatabase:AdminConnectionString`; สร้าง signing key ใหม่สำหรับ `Jwt:SigningKey` อย่านำค่า `Jwt:Key` ที่ระบุว่า dev-only มาใช้ซ้ำ; และเพิ่ม `Platform:AdminUsername` กับ `Platform:AdminPasswordHash` ซึ่งไม่มีใน config เดิม

```powershell
cd C:\web05
notepad WebApi\MassagePlatform.WebApi\appsettings.Development.json
```

ใส่ค่าให้ครบ `ConnectionStrings:Platform`, `TenantDatabase:AdminConnectionString`, `Jwt:SigningKey` (สุ่มใหม่อย่างน้อย 32 bytes), `Platform:AdminUsername` และ `Platform:AdminPasswordHash` ส่วน JWT issuer/audience ตั้งค่าไว้ในไฟล์แล้ว สร้าง hash ของรหัสผ่านผู้ดูแลด้วย `dotnet run --project WebApi\GeneratePlatformPasswordHash` และกรอก hash ใน local config เท่านั้น

platform catalog database ต้องมีอยู่ก่อนเริ่ม API; ถ้ายังไม่มีให้สร้างด้วย `createdb -h localhost -U postgres massage_platform` (คำสั่งอาจถามรหัสผ่าน PostgreSQL) และให้ connection string ใน config ชี้ไปยัง catalog นี้

```powershell
dotnet run --project WebApi\MassagePlatform.WebApi --urls "http://localhost:5080"
```

Production ต้องใช้ secret manager ของ environment นั้น ห้าม deploy `appsettings.Development.json`

ปุ่มทดลองใช้ฟรีใน `WebPromo` ชี้ไป `http://localhost:4200/signup` สำหรับ development; เปลี่ยนเป็น URL ของ WebClient ใน production ก่อนเผยแพร่เว็บไซต์

## เริ่มแอป

API ทำงานที่ `http://localhost:5080`; health check อยู่ที่ `/api/health` และ OpenAPI JSON อยู่ที่ `/openapi/v1.json` ใน Development

หน้าร้าน:

```powershell
cd C:\web05\WebClient
npm install
npm start
```

ผู้ดูแลแพลตฟอร์ม:

```powershell
cd C:\web05\AdminClient
npm install
npm start
```

เปิด AdminClient ที่ `http://localhost:4300` และเข้าสู่ระบบด้วยชื่อผู้ใช้ที่กำหนดใน `Platform:AdminUsername` รหัสผ่านจริงจะไม่เก็บใน repository; เก็บเฉพาะ hash ใน `Platform:AdminPasswordHash` ของไฟล์ local `WebApi\MassagePlatform.WebApi\appsettings.Development.json`

หากต้องการตั้งหรือรีเซ็ตรหัสผ่านผู้ดูแล ให้รันคำสั่งจาก repository root แล้วกรอกรหัสผ่านเมื่อโปรแกรมถาม จากนั้นนำ hash ที่ได้ไปใส่ใน `Platform:AdminPasswordHash` และเริ่ม API ใหม่ ห้ามใส่รหัสผ่านจริงหรือ hash ลง README หรือ commit ลง repository:

```powershell
dotnet run --project WebApi\GeneratePlatformPasswordHash
```

แอป Angular proxy คำขอ `/api` ไปยัง API ที่พอร์ต 5080 ระหว่างพัฒนา พนักงานเข้าสู่ระบบด้วยรหัสร้าน (tenant slug), อีเมลเจ้าของร้าน และรหัสผ่านที่กำหนดตอน provision ร้าน

เปิดหน้าร้านที่ `http://localhost:4200` (ใช้ `localhost` เท่านั้น dev server ไม่รับ `127.0.0.1`)

### บัญชีทดลองใน Development

ร้านตัวอย่างในฐานข้อมูล development ของเครื่องนี้ (มี 2 สาขา หลังเข้าสู่ระบบจะให้เลือกสาขาก่อน):

| ช่อง | ค่า |
| --- | --- |
| รหัสร้าน (Tenant) | `massage-demo` |
| อีเมล | `owner@massage-demo.test` |
| รหัสผ่าน | ไม่เก็บใน repository สอบถามผู้ดูแลโปรเจกต์ |

ถ้าลืมรหัสผ่าน ให้สร้างบัญชีใหม่ผ่าน AdminClient หรือรีเซ็ตคอลัมน์ `PasswordHash` (BCrypt) ในตาราง `Users` ของฐานข้อมูลร้าน

## ทดสอบ

รันจาก repository root:

```powershell
dotnet test MassagePlatform.slnx
cd WebClient; npm test -- --watch=false
cd ..\AdminClient; npm test -- --watch=false
```

## ขอบเขตและข้อจำกัด MVP

- หน้าร้านเชื่อม API สำหรับสาขา บริการ หมอนวด ลูกค้า ห้อง และนัดหมายที่พนักงานบันทึก
- หน้า POS บันทึกยอดขาย รายการบริการ ราคา ณ เวลาขาย สาขา ลูกค้า (ถ้ามี) และวิธีชำระเงินลงฐานข้อมูล tenant; การขายไม่สร้างนัดหมาย
- เมื่อชำระผ่าน POS ระบบสร้างใบเสร็จและบันทึกถาวรในเมนู `/finance`; Owner/Manager ค้นหา ดู พิมพ์ ยกเลิกพร้อมเหตุผล และออกฉบับแทนได้
- การออกใบกำกับภาษีหรือใบเสร็จรับเงิน/ใบกำกับภาษีต้องเปิด VAT กรอกข้อมูลผู้ขายใน `/tax-settings` และระบุข้อมูลผู้ซื้อ; ระบบบันทึกสำเนาข้อมูล ณ วันที่ออกเอกสาร
- แบบฟอร์มเอกสารเป็นเครื่องมือจัดทำเอกสารจากข้อมูลร้าน ไม่ใช่คำรับรองการปฏิบัติตามกฎหมายภาษี ควรตรวจสอบรายละเอียดกับผู้ทำบัญชีก่อนใช้งานจริง
- วิธีชำระเงินใน POS เป็นเพียงการบันทึกประเภทที่พนักงานเลือก (เงินสด/โอน/บัตร) ยังไม่มีการตัดเงินจริงหรือเชื่อมต่อ payment gateway
- ใน Development เจ้าของร้านหรือผู้จัดการเพิ่มชุดข้อมูลตัวอย่างได้ครั้งเดียวจากหน้าแดชบอร์ด; ข้อมูลประกอบด้วยบริการ ทีม ห้อง ลูกค้า นัดหมาย ตารางทำงาน และรายการขาย
- เมนูภายในร้านใช้ URL โดยตรงได้ เช่น `/pos`, `/booking`, `/rooms`, `/appointments`, `/services`, `/team`, `/customers`, `/branches` และ `/users`
- การจัดการสาขา บริการ หมอนวด ห้อง ลูกค้า และบัญชีพนักงานบันทึกผ่าน API; สิทธิ์เพิ่ม/แก้ไข/ปิดใช้งานบัญชีจำกัดตาม role ของ API
- หน้า Booking แสดงปฏิทินจากนัดหมายจริง ส่วน Room Board คำนวณสถานะว่าง/กำลังให้บริการ/จองแล้วจากนัดหมายที่บันทึกไว้และข้อมูลห้องที่เปิดใช้งาน
- หน้าลูกค้าแสดงระดับสมาชิกและคะแนนสะสม; Owner/Manager กำหนดระดับให้ลูกค้าได้ และ POS รองรับการใช้คะแนนเป็นส่วนลดกับการสะสมคะแนนจากยอดสุทธิ
- อัตราสะสมและมูลค่าคะแนนกำหนดแยกตามระดับสมาชิก โดยค่าเริ่มต้นที่เครื่องคำนวณรองรับคือ 1 คะแนนต่อ ฿100 และ ฿1 ต่อคะแนน
- ตารางหมอนวดรองรับเวลาทำงานประจำรายสัปดาห์หลายช่วงต่อวัน วันหยุด และเวลาเฉพาะวัน
- API ตรวจว่าระยะเวลานัดทั้งหมดอยู่ในเวลาทำงานของหมอนวดตามเขตเวลาสาขา
- ผู้ดูแลแพลตฟอร์มสร้างร้านและบัญชีเจ้าของร้าน พร้อม provision ฐานข้อมูลแยกต่อร้าน
- ผู้สนใจสมัครทดลองใช้ฟรีได้ที่ `http://localhost:4200/signup`; ระบบสร้าง tenant, บัญชี Owner, สาขาแรก (เขตเวลา Asia/Bangkok) และ subscription ทดลอง 14 วัน แล้วเข้าสู่ระบบให้อัตโนมัติโดยไม่ต้องยืนยันอีเมล การสมัครจำกัด 5 ครั้งต่อ IP ต่อชั่วโมง
- เมื่อ subscription ทดลองหมดอายุ ระบบปฏิเสธคำขอของ tenant จนกว่าผู้ดูแลแพลตฟอร์มจะกำหนด subscription ใหม่; Tenant เดิมที่ยังไม่มี subscription จะไม่ถูกระงับโดยอัตโนมัติ
- ผู้ดูแลแพลตฟอร์มจัดการบัญชี Owner/Manager/Staff ของร้าน, แพ็กเกจรายเดือนและการกำหนด subscription ด้วยตนเอง; ยังไม่มีการเรียกเก็บเงินจริงหรือ payment gateway
- ผู้ดูแลแพลตฟอร์มกำหนดกฎคอมมิชชันแบบเปอร์เซ็นต์หรือจำนวนคงที่ โดยกฎที่ระบุสาขา/บริการ/พนักงานเจาะจงกว่าจะชนะ และ Priority ใช้ตัดสินเมื่อความเจาะจงเท่ากัน
- การปิดบัญชี Owner ถูกป้องกัน และการเปลี่ยนสถานะ, role, อีเมล หรือรหัสผ่านของผู้ใช้จะทำให้ session เดิมใช้ต่อไม่ได้
- API ตรวจป้องกันการจองซ้อนเวลาสำหรับห้องและหมอนวด
- ยังไม่มีการจองโดยลูกค้า, payment gateway, notifications, recurring work schedules, ประวัติการเปลี่ยน subscription หรือรายงานสรุปคอมมิชชัน

ก่อนใช้งานจริงต้องตั้งค่า secret อย่างปลอดภัย และทดสอบ PostgreSQL, tenant isolation, backup/restore และการ provision ใน environment เป้าหมาย
