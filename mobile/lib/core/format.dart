import 'package:intl/intl.dart';

String formatStamp(String raw, String locale) {
  final time = DateTime.tryParse(raw)?.toLocal();
  if (time == null) return '';
  return DateFormat.yMMMd(locale).add_jm().format(time);
}
