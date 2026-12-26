## Overview
بنية مشروع إضافات Obsidian التي تضم أربعة مستودعات عامة لتوسيع وظائف واجهة Obsidian والكانفاس والجداول [مصدر: مشروع: 09-إضافات-Obsidian].

## Components (name | responsibility | path)
- `reading-rail-sidebar-plus` | شريط تقدم القراءة في سايدبار Obsidian | `Geno12415/reading-rail-sidebar-plus` [مصدر: مشروع: 09-إضافات-Obsidian، بند ١]
- `reading-rail-sidebar-obsidian` | حفظ مواضع القراءة والإعدادات عبر قراءة data.json بنفس الـ plugin id الأصلي | `Geno12415/reading-rail-sidebar-obsidian` [مصدر: مشروع: 09-إضافات-Obsidian، بند ٢]
- `obsidian-canvas-autofit` | ضبط أبعاد نودز النصوص والصفوف والجروبات في الكانفاس تلقائياً | `Geno12415/obsidian-canvas-autofit` [مصدر: مشروع: 09-إضافات-Obsidian، بند ٣]
- `obsidian-rtl` | دعم محاذاة واتجاه الجداول تلقائياً بحسب لغة النص دون تغيير اتجاه النوت | `Geno12415/obsidian-rtl` [مصدر: مشروع: 09-إضافات-Obsidian، بند ٤]

## Data flow
- تنقل إضافة `reading-rail-sidebar-obsidian` بيانات الإعدادات ومواضع القراءة مباشرة عبر الملف التجميعي `.obsidian/plugins/.../data.json` بفضل الاحتفاظ بنفس الـ ID الأصلي للبلوجن [مصدر: مشروع: 09-إضافات-Obsidian، بند ٢].
- تدفق البيانات لباقي المكونات: UNKNOWN [مصدر: مشروع: 09-إضافات-Obsidian].

## External services
- **Google AI Studio App**: التطبيق المسجل على حساب adolf بالمعرف `bd019694-8a2c-4f03-aa2a-b3ab90ac0713` المربوط بمستودع `reading-rail-sidebar-plus` [مصدر: مشروع: 09-إضافات-Obsidian، بند ١].
- **GitHub**: الاستضافة العامة للمستودعات الأربعة تحت حساب `Geno12415` [مصدر: مشروع: 09-إضافات-Obsidian].

## Constraints
- جميع المستودعات الأربعة عامة (Public) [مصدر: مشروع: 09-إضافات-Obsidian، ملاحظات].
- لا توجد مجلدات `docs/` ولا قضايا مفتوحة (Issues) على GitHub للمستودعات الأربعة [مصدر: مشروع: 09-إضافات-Obsidian، ملاحظات].
- غياب أي معلومات مسبقة في الذاكرة الموحدة `/memory` عن المشاريع الأربعة [مصدر: مشروع: 09-إضافات-Obsidian، مقدمة الليدجر].