---
id: preserve-plugin-id-for-fork-compatibility
trigger: "when creating a modified fork of an existing Obsidian plugin to replace the installed version seamlessly"
confidence: 0.6
domain: workflow
scope: global
updated: 2026-12-24
---
## Action
احتفظ بحقوق المؤلف الأصلي واستخدم نفس الـ plugin id في ملف `manifest.json` عند تعديل أو إطلاق فورك من بلوجن مثبت لدى المستخدمين.

## Evidence (source name + what happened)
مشروع: 09-إضافات-Obsidian بند ٢ + قام البلوجن `Geno12415/reading-rail-sidebar-obsidian` بإعادة استخدام نفس الـ ID الخاص ببلوجن yunmin311، مما سمح لقارئ الإعدادات باستعادة نفس ملف `data.json` والاحتفاظ بمواضع القراءة والإعدادات السابقة دون تصفيرها.