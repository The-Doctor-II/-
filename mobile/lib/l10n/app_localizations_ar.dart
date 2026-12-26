// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Arabic (`ar`).
class AppLocalizationsAr extends AppLocalizations {
  AppLocalizationsAr([String locale = 'ar']) : super(locale);

  @override
  String get appTitle => 'المساعد الأكاديمي';

  @override
  String get loginSubtitle => 'اسأل عن اللوائح الجامعية مع ذكر الصفحة.';

  @override
  String get chat => 'المحادثة';

  @override
  String get history => 'السجل';

  @override
  String get profile => 'الحساب';

  @override
  String get documents => 'اللوائح';

  @override
  String get signIn => 'تسجيل الدخول';

  @override
  String get signUp => 'إنشاء حساب';

  @override
  String get signOut => 'تسجيل الخروج';

  @override
  String get email => 'البريد الإلكتروني';

  @override
  String get password => 'كلمة المرور';

  @override
  String get needAccount => 'ليس لديك حساب؟';

  @override
  String get haveAccount => 'لديك حساب؟';

  @override
  String get confirmEmail => 'تحقق من بريدك لتأكيد الحساب، ثم سجّل الدخول.';

  @override
  String get invalidEmail => 'أدخل بريداً إلكترونياً صالحاً.';

  @override
  String get shortPassword => 'يجب أن تكون كلمة المرور 6 أحرف على الأقل.';

  @override
  String get missingConfig =>
      'عيّن SUPABASE_URL و SUPABASE_ANON_KEY عبر --dart-define قبل تسجيل الدخول.';

  @override
  String get language => 'اللغة';

  @override
  String get theme => 'المظهر';

  @override
  String get themeSystem => 'تلقائي';

  @override
  String get themeLight => 'فاتح';

  @override
  String get themeDark => 'داكن';

  @override
  String get role => 'الدور';

  @override
  String get roleStudent => 'طالب';

  @override
  String get roleAdmin => 'مدير';

  @override
  String get status => 'الحالة';

  @override
  String get clearHistory => 'مسح السجل';

  @override
  String get clearHistoryTitle => 'مسح كل المحادثات؟';

  @override
  String get clearHistoryBody => 'سيُحذف كل سجل المحادثات المرتبط بحسابك.';

  @override
  String get cancel => 'إلغاء';

  @override
  String get delete => 'حذف';

  @override
  String get save => 'حفظ';

  @override
  String get newChat => 'محادثة جديدة';

  @override
  String get messageHint => 'اكتب سؤالك هنا…';

  @override
  String get send => 'إرسال';

  @override
  String get greeting => 'اسأل عن اللوائح الأكاديمية.';

  @override
  String get example1 => 'ما هي شروط مرتبة الشرف؟';

  @override
  String get example2 => 'ما هو الحد الأدنى للساعات المعتمدة؟';

  @override
  String get example3 => 'ما شروط الإنذار الأكاديمي؟';

  @override
  String get example4 => 'كيف يُحسب المعدل التراكمي؟';

  @override
  String pageLabel(int page) {
    return 'صفحة $page';
  }

  @override
  String get noPage => 'بدون رقم صفحة';

  @override
  String get openSource => 'فتح المصدر';

  @override
  String get thinking => 'أبحث في اللوائح…';

  @override
  String get emptyHistory => 'لا توجد محادثات بعد.';

  @override
  String get loadMore => 'المزيد';

  @override
  String get deleteSessionTitle => 'حذف هذه المحادثة؟';

  @override
  String get deleteSessionBody => 'ستُحذف رسائل هذه المحادثة.';

  @override
  String get statusProcessing => 'قيد الفهرسة';

  @override
  String get statusReady => 'جاهزة';

  @override
  String get statusFailed => 'فشلت';

  @override
  String get upload => 'رفع لائحة';

  @override
  String get titleLabel => 'العنوان';

  @override
  String get pickPdf => 'اختيار PDF';

  @override
  String get pdfRequired => 'اختر ملف PDF.';

  @override
  String get notPdf => 'هذا الملف ليس PDF.';

  @override
  String get rename => 'إعادة التسمية';

  @override
  String get replace => 'استبدال الملف';

  @override
  String get reindex => 'إعادة الفهرسة';

  @override
  String get search => 'بحث';

  @override
  String get statDocuments => 'اللوائح';

  @override
  String get statChunks => 'المقاطع';

  @override
  String get statFailed => 'الفاشلة';

  @override
  String get pages => 'الصفحات';

  @override
  String get chunks => 'المقاطع';

  @override
  String get updated => 'آخر تحديث';

  @override
  String get noDocuments => 'لا توجد لوائح بعد.';

  @override
  String get replaceTitle => 'استبدال ملف هذه اللائحة؟';

  @override
  String get replaceBody => 'يُستبدل الملف المخزّن وتُفهرس اللائحة من جديد.';

  @override
  String get reindexTitle => 'إعادة فهرسة هذه اللائحة؟';

  @override
  String get reindexBody => 'يُعاد تقطيع الملف المخزّن وتضمينه.';

  @override
  String get deleteDocumentTitle => 'حذف هذه اللائحة؟';

  @override
  String get deleteDocumentBody => 'يُحذف الملف والمقاطع المفهرسة.';

  @override
  String get titleRequired => 'العنوان مطلوب.';

  @override
  String get retry => 'إعادة المحاولة';

  @override
  String get dash => '—';
}
