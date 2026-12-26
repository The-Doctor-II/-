import 'citation.dart';

class ChatMessage {
  const ChatMessage({
    required this.role,
    required this.content,
    this.id,
    this.citations = const [],
    this.followUps = const [],
    this.createdAt,
  });

  final String? id;
  final String role;
  final String content;
  final List<Citation> citations;
  final List<String> followUps;
  final DateTime? createdAt;

  bool get isUser => role == 'user';

  factory ChatMessage.fromJson(Map<String, dynamic> json) {
    return ChatMessage(
      id: json['id'] as String?,
      role: json['role'] as String? ?? 'assistant',
      content: json['content'] as String? ?? '',
      citations: citationsFromJson(json['citations']),
      createdAt: DateTime.tryParse(json['created_at'] as String? ?? ''),
    );
  }
}

class ChatReply {
  const ChatReply({
    required this.sessionId,
    required this.answer,
    required this.grounded,
    required this.followUps,
    required this.citations,
  });

  final String sessionId;
  final String answer;
  final bool grounded;
  final List<String> followUps;
  final List<Citation> citations;

  factory ChatReply.fromJson(Map<String, dynamic> json) {
    final followUps = json['followUps'];
    return ChatReply(
      sessionId: json['sessionId'] as String? ?? '',
      answer: json['answer'] as String? ?? '',
      grounded: json['grounded'] == true,
      followUps: followUps is List
          ? [for (final item in followUps) if (item is String) item]
          : const [],
      citations: citationsFromJson(json['citations']),
    );
  }
}
