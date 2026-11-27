# Code Review — `ac22f14` Fix review findings: subscription end dates, overview zones, payment race

วันที่รีวิว: 2026-11-20 · ขอบเขต: commit ล่าสุดบน `main` (8 ไฟล์, +124 / −32)

## สรุปภาพรวม

commit นี้แก้ 3 เรื่อง และทุกเรื่องแก้ถูกทาง:

| ส่วน | สิ่งที่เปลี่ยน | ผล |
| --- | --- | --- |
| AdminClient | วันสิ้นสุด subscription นับรวมวันนั้นด้วย (หมดตอนเที่ยงคืนของวันถัดไปตามเวลากรุงเทพฯ) และวันที่ที่ไม่ได้แก้ยังคงเวลาเดิมทุกวินาที | ✅ ถูกต้อง, มีเทสต์ |
| WebClient (ภาพรวม) | ช่วงวันที่ใช้ดึงข้อมูลครอบทุก time zone ของสาขา และแต่ละรายการนับตามวันของสาขาตัวเอง | ✅ ถูกต้อง, มีเทสต์ |
| API | ตอนสร้างบิล อ่านคิวนัดภายใต้ advisory lock และการเปลี่ยนสถานะคิวใช้ lock ตัวเดียวกัน | ✅ ปิด race ระหว่างการยกเลิกคิวกับการชำระเงินได้ แต่ยังมีช่องโหว่ข้างเคียง (ข้อ 1) |

พบประเด็น **ระดับกลาง 1 ข้อ** และ **ระดับต่ำ 2 ข้อ** ไม่มีข้อที่ต้อง block

---

## ประเด็นที่พบ

### 1. 🟠 ระดับกลาง: `PUT /appointments/{id}` ไม่ได้ใช้ lock เดียวกัน การแก้คิวจึงยังแข่งกับการชำระเงินได้ — ✅ แก้แล้ว

> แก้แล้ว: `Update` เปิด transaction และใช้ `pg_advisory_xact_lock(SaleNumberLockKey)` ก่อนอ่านคิว และ commit เฉพาะเมื่อบันทึกสำเร็จ

**ไฟล์:** [AppointmentsController.cs:52-69](WebApi/MassagePlatform.WebApi/Controllers/AppointmentsController.cs#L52-L69)

`Update` ยอมให้แก้คิวที่สถานะ `InProgress` ได้ ซึ่งเป็นสถานะเดียวกับที่ชำระเงินได้ แต่ endpoint นี้ไม่ได้ใช้ `pg_advisory_xact_lock(SaleNumberLockKey)`

**ลำดับเหตุการณ์ที่ทำให้พัง:**
1. ผู้จัดการเปิดหน้าจอแก้คิวแล้วกดบันทึก `Update` อ่านคิวมา ตอนนั้นยังไม่มี `PaidSaleId` จึงผ่านการตรวจ
2. ในเวลาเดียวกัน แคชเชียร์กดชำระเงิน `SalesController.Create` ได้ lock แล้วตรวจว่ารายละเอียดบิลตรงกับคิว จากนั้นบันทึก `PaidSaleId` และตั้งสถานะเป็น `Completed`
3. `Update` บันทึกต่อ และเขียนทับ `StaffId` / `RoomId` / `ServiceId` / `StartsAt`

**ผลที่ได้:** คิวที่ชำระเงินแล้วมีหมอนวด ห้อง หรือบริการไม่ตรงกับบิล ทำให้ค่าคอมมิชชันและรายงานคลาดเคลื่อน ซึ่งเป็นกฎที่ commit นี้ตั้งใจจะป้องกันอยู่แล้ว ("รายละเอียดบิลต้องตรงกับคิวนัดที่เชื่อมไว้")

**แนวทางแก้:** ครอบ `Update` ด้วย transaction และ lock ตัวเดียวกับ `SetStatus` ก่อน `FindAsync` เช่น

```csharp
await using var transaction = await db.Database.BeginTransactionAsync(ct);
await db.Database.ExecuteSqlInterpolatedAsync(
    $"SELECT pg_advisory_xact_lock({SalesController.SaleNumberLockKey})", ct);
var appointment = await db.Appointments.FindAsync([id], ct);
// ... เหมือนเดิม ...
// commit หลัง SaveWithOverlapResponse สำเร็จ
```

หรือเพิ่ม concurrency token (เช่น `xmin`) ให้ `Appointment` ซึ่งจะป้องกันการเขียนทับแบบนี้ได้ในทุก endpoint

---

### 2. 🟡 ระดับต่ำ: subscription เดิมที่บันทึกด้วยโค้ดเก่าจะแสดงวันสิ้นสุดเร็วขึ้น 1 วัน — ✅ แก้แล้ว

> แก้แล้ว: เพิ่ม migration `20261120120000_MakeSubscriptionEndDatesInclusive` เลื่อน `EndsAt` ที่เป็นเที่ยงคืนพอดีตามเวลากรุงเทพฯ ไป +1 วัน

**ไฟล์:** [AdminClient/src/app/app.ts](AdminClient/src/app/app.ts) (`bangkokEndDate`)

โค้ดเก่าบันทึก `endsAt` เป็นเที่ยงคืนต้นวันที่เลือก เช่น เลือกวันที่ 30 แล้วสิทธิ์หมดตอน 30 เวลา 00:00 ส่วน `bangkokEndDate` ตัวใหม่ลบ 1 ms ก่อนแปลงเป็นวันที่ ข้อมูลเดิมจึงแสดงเป็น "ถึง 29"

- **ด้านความหมาย:** ถูกต้องกว่าเดิม เพราะสิทธิ์หมดตั้งแต่ต้นวันที่ 30 จริงๆ
- **ผลข้างเคียง:** ถ้าแอดมินเห็น "29" แล้วเลือกกลับเป็น "30" ระบบจะบันทึกเป็นสิ้นวันที่ 30 ทำให้สิทธิ์ยาวขึ้น 1 วันโดยไม่ตั้งใจ

**แนวทาง:** แจ้งทีมแอดมินเรื่องการเปลี่ยนความหมาย หรือทำ data migration ครั้งเดียวสำหรับ `EndsAt` ที่ตรงกับเที่ยงคืนพอดี ถ้าต้องการรักษาวันที่ที่แอดมินเคยเลือกไว้

---

### 3. 🟡 ระดับต่ำ: คำเตือนหมดอายุใน WebClient แสดงวันไม่ตรงกับ AdminClient — ✅ แก้แล้ว

> แก้แล้ว: `subscriptionEndLabel` แสดงเวลาเที่ยงคืนพอดีเป็น "สิ้นวันที่ <วันก่อนหน้า>" พร้อมเทสต์

**ไฟล์:** [workspace.store.ts:82-87](WebClient/src/app/core/workspace.store.ts#L82-L87)

คำเตือนก่อนทดลองใช้หมดอายุแสดงวันและเวลาของ `endsAt` ตรงๆ (`dateStyle` + `timeStyle`) เมื่อวันสิ้นสุดกลายเป็นเที่ยงคืนของวันถัดไป ร้านจะเห็น "21 พ.ย. 00:00" ขณะที่ AdminClient แสดง "ถึง 20 พ.ย."

**แนวทาง:** ถ้าเวลาเป็น 00:00 พอดี ให้แสดงเป็น "ถึงสิ้นวัน 20 พ.ย." ด้วยตรรกะเดียวกับ `bangkokEndDate`

---

## จุดที่ตรวจแล้วไม่มีปัญหา

- **early return ภายใน transaction** (`SetStatus`, `Create` ของ Sales): `await using` จะ dispose และ rollback ให้เอง lock จึงถูกปล่อยถูกต้อง
- **ขอบเขตของ lock:** advisory lock มีผลแค่ภายใน database และแต่ละร้านมี database ของตัวเอง ร้านต่างๆ จึงไม่ต้องรอกัน
- **Void บิล** ใช้ lock ตัวเดียวกันอยู่แล้ว ([SalesController.cs:283](WebApi/MassagePlatform.WebApi/Controllers/SalesController.cs#L283))
- **`selectedDayRange`** ใช้ `activeBranches` เป็นช่วงดึงข้อมูล แต่ `isOnSelectedDate` ใช้ `timeZoneOf` ซึ่งค้นจากทุกสาขา คิวของสาขาที่ปิดไปแล้วจึงยังกรองตามวันได้ถูก
- **`currentAppointmentsKey`** ยังเป็น `date|branch` ซึ่งพอแล้ว เพราะ time zone ขึ้นกับสาขา
- **`completedRevenue`** กรองด้วย `isOnSelectedDate` เพราะช่วงที่ดึงมากว้างกว่าหนึ่งวันเมื่อมีหลาย zone ในหน้า dashboard ไม่มีจุดอื่นที่ใช้ `this.sales` โดยไม่กรอง
- **Bangkok ไม่มี DST** การบวก 24 ชั่วโมงใน `bangkokEndOfDay` จึงปลอดภัย
- **เทสต์:** มีเทสต์ใหม่ทั้งใน `app.spec.ts` และ `workspace.store.spec.ts` ครอบเคสหลัก แต่ยังไม่มีเทสต์ฝั่ง API สำหรับ race เรื่อง lock (ทดสอบยากและไม่บังคับ)

## แผนแก้ไข

| # | ประเด็น | วิธีแก้ | ไฟล์ | สถานะ |
| --- | --- | --- | --- | --- |
| 1 | แก้คิวแข่งกับการชำระเงิน | `Update` เปิด transaction + `pg_advisory_xact_lock(SaleNumberLockKey)` ก่อนอ่านคิว, commit เฉพาะเมื่อบันทึกสำเร็จ | `Controllers/AppointmentsController.cs` | ✅ เสร็จ (`278873f`) |
| 2 | วันหมดอายุเดิมแสดงเร็วไป 1 วัน | Platform migration เลื่อน `EndsAt` ที่เป็นเที่ยงคืนตามเวลากรุงเทพฯ +1 วัน (เลือกตามที่ตกลง) | `Data/Migrations/Platform/20261120120000_MakeSubscriptionEndDatesInclusive.cs` | ✅ เสร็จ (`278873f`) |
| 3 | คำเตือนหมดอายุแสดง "00:00 วันถัดไป" | `subscriptionEndLabel` แสดงเป็น "สิ้นวันที่ <วันก่อนหน้า>" + เทสต์ | `WebClient/src/app/core/workspace.store.ts` | ✅ เสร็จ (`278873f`) |

### ผลการทดสอบ

- `dotnet build` ผ่าน, `dotnet test` ผ่าน 63/63
- WebClient `workspace.store.spec.ts` ผ่าน 8/8

### งานที่ยังเหลือ

1. **ตรวจ migration กับฐานข้อมูลจริง** — ✅ ตรวจแล้ว (2026-11-27)
   - `20261120120000_MakeSubscriptionEndDatesInclusive` อยู่ใน `__EFMigrationsHistory` ของฐานข้อมูล platform แล้ว
   - จาก 11 ร้าน มีแถวที่เป็นเที่ยงคืนพอดีแค่ `massage-demo` (`EndsAt` = 22 ธ.ค. 2026 00:00 เวลากรุงเทพฯ จึงแสดงเป็น "ถึง 21 ธ.ค.") ที่เหลือเป็นร้านทดลองที่วันสิ้นสุดมีเวลาติดมา จึงไม่โดน migration
   - ⚠️ ให้ยืนยันว่า `massage-demo` ควรหมดสิ้นวันที่ 21 ธ.ค. จริง ถ้าแถวนี้ถูกบันทึกด้วยโค้ดใหม่ก่อน migration จะถูกเลื่อนซ้ำ 1 วัน
   ```sql
   SELECT "TenantId", "EndsAt" AT TIME ZONE 'Asia/Bangkok' AS ends_bkk FROM "Subscriptions" ORDER BY 2;
   ```
2. **(ไม่บังคับ)** เพิ่ม integration test สำหรับ race ของ lock (ต้องใช้ PostgreSQL จริง) — ยังไม่ได้ทำ
3. **เพิ่ม concurrency token (`xmin`) ให้ `Appointment`** — ✅ เสร็จ
   - `TenantDbContext` map shadow property `xmin` (`IsRowVersion`) ไม่โผล่ใน JSON ที่ API ส่งกลับ
   - migration `20261127101527_AddAppointmentConcurrencyToken` ไม่แก้ตาราง เพราะ `xmin` เป็นคอลัมน์ระบบของ PostgreSQL ตรวจจาก SQL ที่ generate แล้ว
   - `ConcurrencyConflictFilter` แปลง `DbUpdateConcurrencyException` เป็น 409 "ข้อมูลนี้ถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดข้อมูลใหม่แล้วลองอีกครั้ง"
   - เทสต์ใหม่ `AppointmentConcurrencyTests` (3 เคส): `dotnet test` ผ่าน 150/150
