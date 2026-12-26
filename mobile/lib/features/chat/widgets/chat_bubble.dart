import 'package:flutter/material.dart';

import '../models/message.dart';
import 'citation_card.dart';

class ChatBubble extends StatelessWidget {
  const ChatBubble({
    super.key,
    required this.message,
    required this.onOpenCitation,
  });

  final ChatMessage message;
  final void Function(ChatMessage message, int index) onOpenCitation;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final user = message.isUser;
    final background = user ? scheme.primaryContainer : scheme.surfaceContainerHighest;
    final foreground = user ? scheme.onPrimaryContainer : scheme.onSurface;
    return Align(
      alignment: user ? AlignmentDirectional.centerEnd : AlignmentDirectional.centerStart,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 640),
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 6),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: background,
            borderRadius: BorderRadius.circular(16),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(message.content, style: TextStyle(color: foreground, height: 1.5)),
              for (var i = 0; i < message.citations.length; i++)
                CitationCard(
                  citation: message.citations[i],
                  onOpen: () => onOpenCitation(message, i),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
