# Obsidian Plugins (إضافات Obsidian) [مصدر: مشروع: 09-إضافات-Obsidian]

## Purpose
تجميع وتطوير إضافات Obsidian العامة المفتوحة المصدر المعتمدة على JavaScript وTypeScript لتطوير واجهة القراءة والكانفاس والجداول [مصدر: مشروع: 09-إضافات-Obsidian، البنود ١-٤].

## Features
- **reading-rail-sidebar-plus**: شريط تقدم القراءة في سايدبار Obsidian (فورك من reading-rail-sidebar) [مصدر: مشروع: 09-إضافات-Obsidian، بند ١].
- **reading-rail-sidebar-obsidian**: نسخة معدلة v0.3.0 من بلوجن yunmin311 تحتفظ بحقوق المؤلف ونفس الـ plugin id للحفاظ على الإعدادات ومواضع القراءة في data.json [مصدر: مشروع: 09-إضافات-Obsidian، بند ٢].
- **obsidian-canvas-autofit**: تكبير نود النص في الكانفاس لتظهر بالكامل، وتساوى ارتفاع الصفوف تلقائياً، وتكبير الجروبات دون التعديل على النودز اليدوية أو الصور أو الـ PDF [مصدر: مشروع: 09-إضافات-Obsidian، بند ٣].
- **obsidian-rtl**: تحديد اتجاه الجداول تلقائياً حسب اللغة (عربي -> RTL وإعادة محاذاة الأعمدة والخلايا لليمين، إنجليزي -> LTR) في Reading view وLive Preview على الديسكتوب والموبايل [مصدر: مشروع: 09-إضافات-Obsidian، بند ٤].

## Setup
- **reading-rail-sidebar-plus**: نسخ الملفات `main.js`, `manifest.json`, `styles.css`, `locales.js`, `i18n.js` إلى المسار `.obsidian/plugins/reading-rail-sidebar-plus/` [مصدر: مشروع: 09-إضافات-Obsidian، بند ١].
- **باقي الإضافات**: UNKNOWN [مصدر: غير مذكورة تفاصيل التركيب في مشروع: 09-إضافات-Obsidian].

## Usage
- انظر `ARCHITECTURE.md` للتعرف على المكونات وتدفق البيانات [مصدر: ربط مع هيكل المجلدات القياسي].
- خطوات التشغيل التفصيلية الخاصة بكل إضافة: UNKNOWN [مصدر: مشروع: 09-إضافات-Obsidian].

## Project structure
- `reading-rail-sidebar-plus`: `Geno12415/reading-rail-sidebar-plus` (عام، JavaScript) [مصدر: مشروع: 09-إضافات-Obsidian، بند ١].
- `reading-rail-sidebar-obsidian`: `Geno12415/reading-rail-sidebar-obsidian` (عام، JavaScript) [مصدر: مشروع: 09-إضافات-Obsidian، بند ٢].
- `obsidian-canvas-autofit`: `Geno12415/obsidian-canvas-autofit` (عام، JavaScript) [مصدر: مشروع: 09-إضافات-Obsidian، بند ٣].
- `obsidian-rtl`: `Geno12415/obsidian-rtl` (عام، TypeScript) [مصدر: مشروع: 09-إضافات-Obsidian، بند ٤].