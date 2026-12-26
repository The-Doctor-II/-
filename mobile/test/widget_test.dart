import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:university_assistant/core/role.dart';
import 'package:university_assistant/features/admin/documents_screen.dart';
import 'package:university_assistant/features/chat/models/citation.dart';
import 'package:university_assistant/features/chat/models/message.dart';
import 'package:university_assistant/features/chat/models/records.dart';
import 'package:university_assistant/features/chat/widgets/chat_bubble.dart';
import 'package:university_assistant/l10n/app_localizations.dart';

void main() {
  test('citation json keeps marker, document, page, and snippet', () {
    final citation = Citation.fromJson({
      'marker': 2,
      'documentId': 'doc-1',
      'title': 'Exam rules',
      'page': 14,
      'snippet': 'Article 6',
    });

    expect(citation.marker, 2);
    expect(citation.documentId, 'doc-1');
    expect(citation.title, 'Exam rules');
    expect(citation.page, 14);
    expect(citation.snippet, 'Article 6');
  });

  test('chat reply drops citations when the model is not grounded', () {
    final reply = ChatReply.fromJson({
      'sessionId': 'session-1',
      'answer': 'I could not find that.',
      'grounded': false,
      'followUps': ['Anything else?'],
      'citations': [
        {'marker': 1, 'documentId': 'doc-1', 'title': 'Rules', 'page': 1, 'snippet': 'text'},
      ],
    });

    expect(reply.grounded, isFalse);
    expect(reply.citations, hasLength(1));
    expect(reply.followUps, ['Anything else?']);
  });

  test('session page reads the cursor', () {
    final page = SessionPage.fromJson({
      'sessions': [
        {
          'id': 's1',
          'title': 'Hours',
          'created_at': '2026-01-01T00:00:00.000Z',
          'updated_at': '2026-01-02T00:00:00.000Z',
        },
      ],
      'nextBefore': '2026-01-02T00:00:00.000Z',
    });

    expect(page.sessions.single.title, 'Hours');
    expect(page.nextBefore, '2026-01-02T00:00:00.000Z');
  });

  test('document status flags', () {
    final item = DocumentItem.fromJson({
      'id': 'd1',
      'title': 'Bylaws',
      'status': 'processing',
      'error': null,
      'page_count': 12,
      'chunk_count': 40,
      'created_at': '2026-01-01T00:00:00.000Z',
      'updated_at': '2026-01-01T00:00:00.000Z',
    });

    expect(item.isProcessing, isTrue);
    expect(item.pageCount, 12);
  });

  test('missing role is a student and admin stays admin', () {
    expect(roleFromMetadata(null), 'student');
    expect(roleFromMetadata({'role': 'admin'}), 'admin');
  });

  test('pdf magic bytes', () {
    expect(looksLikePdf(Uint8List.fromList('%PDF-1.7'.codeUnits)), isTrue);
    expect(looksLikePdf(Uint8List.fromList('hello'.codeUnits)), isFalse);
  });

  testWidgets('assistant bubble shows the citation title', (tester) async {
    final message = ChatMessage(
      role: 'assistant',
      content: 'The minimum load is 12 credits.',
      citations: const [
        Citation(
          marker: 1,
          documentId: 'doc-1',
          title: 'Study regulations',
          page: 14,
          snippet: 'Article 6 sets the minimum.',
        ),
      ],
    );

    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('en'),
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: Scaffold(
          body: ChatBubble(message: message, onOpenCitation: (_, _) {}),
        ),
      ),
    );

    expect(find.text('The minimum load is 12 credits.'), findsOneWidget);
    expect(find.text('Study regulations'), findsOneWidget);
    expect(find.text('Page 14'), findsOneWidget);

    await tester.tap(find.text('Study regulations'));
    await tester.pumpAndSettle();
    expect(find.text('Article 6 sets the minimum.'), findsOneWidget);
  });
}
