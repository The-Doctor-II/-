import 'message.dart';

class ChatSessionSummary {
  const ChatSessionSummary({
    required this.id,
    required this.title,
    required this.createdAt,
    required this.updatedAt,
  });

  final String id;
  final String? title;
  final String createdAt;
  final String updatedAt;

  DateTime? get updatedAtTime => DateTime.tryParse(updatedAt)?.toLocal();

  factory ChatSessionSummary.fromJson(Map<String, dynamic> json) {
    return ChatSessionSummary(
      id: json['id'] as String,
      title: json['title'] as String?,
      createdAt: json['created_at'] as String? ?? '',
      updatedAt: json['updated_at'] as String? ?? '',
    );
  }
}

class SessionPage {
  const SessionPage({required this.sessions, required this.nextBefore});

  final List<ChatSessionSummary> sessions;
  final String? nextBefore;

  factory SessionPage.fromJson(Map<String, dynamic> json) {
    final raw = json['sessions'];
    return SessionPage(
      sessions: raw is List
          ? [
              for (final item in raw)
                if (item is Map)
                  ChatSessionSummary.fromJson(Map<String, dynamic>.from(item)),
            ]
          : const [],
      nextBefore: json['nextBefore'] as String?,
    );
  }
}

class SessionDetail {
  const SessionDetail({required this.session, required this.messages});

  final ChatSessionSummary session;
  final List<ChatMessage> messages;

  factory SessionDetail.fromJson(Map<String, dynamic> json) {
    final raw = json['messages'];
    return SessionDetail(
      session: ChatSessionSummary.fromJson(
        Map<String, dynamic>.from(json['session'] as Map),
      ),
      messages: raw is List
          ? [
              for (final item in raw)
                if (item is Map)
                  ChatMessage.fromJson(Map<String, dynamic>.from(item)),
            ]
          : const [],
    );
  }
}

class DocumentItem {
  const DocumentItem({
    required this.id,
    required this.title,
    required this.status,
    required this.error,
    required this.pageCount,
    required this.chunkCount,
    required this.createdAt,
    required this.updatedAt,
  });

  final String id;
  final String title;
  final String status;
  final String? error;
  final int? pageCount;
  final int? chunkCount;
  final String createdAt;
  final String updatedAt;

  bool get isProcessing => status == 'processing';
  bool get isFailed => status == 'failed';

  DateTime? get updatedAtTime => DateTime.tryParse(updatedAt)?.toLocal();

  factory DocumentItem.fromJson(Map<String, dynamic> json) {
    return DocumentItem(
      id: json['id'] as String,
      title: json['title'] as String? ?? '',
      status: json['status'] as String? ?? 'ready',
      error: json['error'] as String?,
      pageCount: (json['page_count'] as num?)?.toInt(),
      chunkCount: (json['chunk_count'] as num?)?.toInt(),
      createdAt: json['created_at'] as String? ?? '',
      updatedAt: json['updated_at'] as String? ?? '',
    );
  }
}
