import 'package:flutter/material.dart';

class FollowUpChips extends StatelessWidget {
  const FollowUpChips({super.key, required this.questions, required this.onSelected});

  final List<String> questions;
  final ValueChanged<String> onSelected;

  @override
  Widget build(BuildContext context) {
    if (questions.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final question in questions)
            ActionChip(
              label: Text(question),
              onPressed: () => onSelected(question),
            ),
        ],
      ),
    );
  }
}
