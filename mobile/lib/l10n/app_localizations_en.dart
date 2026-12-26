// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appTitle => 'Academic Assistant';

  @override
  String get loginSubtitle =>
      'Ask about university regulations, with page citations.';

  @override
  String get chat => 'Chat';

  @override
  String get history => 'History';

  @override
  String get profile => 'Profile';

  @override
  String get documents => 'Regulations';

  @override
  String get signIn => 'Sign in';

  @override
  String get signUp => 'Create account';

  @override
  String get signOut => 'Sign out';

  @override
  String get email => 'Email';

  @override
  String get password => 'Password';

  @override
  String get needAccount => 'No account yet?';

  @override
  String get haveAccount => 'Already have an account?';

  @override
  String get confirmEmail =>
      'Check your email to confirm the account, then sign in.';

  @override
  String get invalidEmail => 'Enter a valid email address.';

  @override
  String get shortPassword => 'Password must be at least 6 characters.';

  @override
  String get missingConfig =>
      'Set SUPABASE_URL and SUPABASE_ANON_KEY with --dart-define before signing in.';

  @override
  String get language => 'Language';

  @override
  String get theme => 'Theme';

  @override
  String get themeSystem => 'System';

  @override
  String get themeLight => 'Light';

  @override
  String get themeDark => 'Dark';

  @override
  String get role => 'Role';

  @override
  String get roleStudent => 'Student';

  @override
  String get roleAdmin => 'Admin';

  @override
  String get status => 'Status';

  @override
  String get clearHistory => 'Clear history';

  @override
  String get clearHistoryTitle => 'Clear all conversations?';

  @override
  String get clearHistoryBody =>
      'This deletes every saved conversation for your account.';

  @override
  String get cancel => 'Cancel';

  @override
  String get delete => 'Delete';

  @override
  String get save => 'Save';

  @override
  String get newChat => 'New chat';

  @override
  String get messageHint => 'Ask a question…';

  @override
  String get send => 'Send';

  @override
  String get greeting => 'Ask about the academic regulations.';

  @override
  String get example1 => 'What are the honors requirements?';

  @override
  String get example2 => 'What is the minimum credit load?';

  @override
  String get example3 => 'What are the academic warning rules?';

  @override
  String get example4 => 'How is the GPA calculated?';

  @override
  String pageLabel(int page) {
    return 'Page $page';
  }

  @override
  String get noPage => 'No page number';

  @override
  String get openSource => 'Open source';

  @override
  String get thinking => 'Looking through the regulations…';

  @override
  String get emptyHistory => 'No conversations yet.';

  @override
  String get loadMore => 'Load more';

  @override
  String get deleteSessionTitle => 'Delete this conversation?';

  @override
  String get deleteSessionBody =>
      'The messages in this conversation will be removed.';

  @override
  String get statusProcessing => 'Indexing';

  @override
  String get statusReady => 'Ready';

  @override
  String get statusFailed => 'Failed';

  @override
  String get upload => 'Upload regulation';

  @override
  String get titleLabel => 'Title';

  @override
  String get pickPdf => 'Choose PDF';

  @override
  String get pdfRequired => 'Choose a PDF file.';

  @override
  String get notPdf => 'That file is not a PDF.';

  @override
  String get rename => 'Rename';

  @override
  String get replace => 'Replace PDF';

  @override
  String get reindex => 'Re-index';

  @override
  String get search => 'Search';

  @override
  String get statDocuments => 'Regulations';

  @override
  String get statChunks => 'Chunks';

  @override
  String get statFailed => 'Failed';

  @override
  String get pages => 'Pages';

  @override
  String get chunks => 'Chunks';

  @override
  String get updated => 'Updated';

  @override
  String get noDocuments => 'No regulations yet.';

  @override
  String get replaceTitle => 'Replace this PDF?';

  @override
  String get replaceBody =>
      'The stored file is replaced and the regulation is indexed again.';

  @override
  String get reindexTitle => 'Re-index this regulation?';

  @override
  String get reindexBody => 'The stored PDF is chunked and embedded again.';

  @override
  String get deleteDocumentTitle => 'Delete this regulation?';

  @override
  String get deleteDocumentBody =>
      'The file and its indexed chunks are removed.';

  @override
  String get titleRequired => 'A title is required.';

  @override
  String get retry => 'Retry';

  @override
  String get dash => '—';
}
