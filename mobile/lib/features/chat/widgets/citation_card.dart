import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../models/citation.dart';

class CitationCard extends StatefulWidget {
  const CitationCard({
    super.key,
    required this.citation,
    required this.onOpen,
  });

  final Citation citation;
  final VoidCallback onOpen;

  @override
  State<CitationCard> createState() => _CitationCardState();
}

class _CitationCardState extends State<CitationCard> {
  var _expanded = false;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final citation = widget.citation;
    final scheme = Theme.of(context).colorScheme;
    final page = citation.page;
    return Card(
      margin: const EdgeInsets.only(top: 8),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: scheme.outlineVariant),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () => setState(() => _expanded = !_expanded),
        child: Container(
          decoration: BoxDecoration(
            border: BorderDirectional(
              start: BorderSide(color: scheme.primary, width: 4),
            ),
          ),
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(Icons.description_outlined, size: 18, color: scheme.primary),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      citation.title,
                      style: Theme.of(context).textTheme.titleSmall,
                    ),
                  ),
                  Text(
                    '${citation.marker}',
                    style: Theme.of(context).textTheme.labelMedium,
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(page == null ? l10n.noPage : l10n.pageLabel(page)),
              if (_expanded) ...[
                const SizedBox(height: 8),
                Text(citation.snippet),
                Align(
                  alignment: AlignmentDirectional.centerEnd,
                  child: TextButton.icon(
                    onPressed: widget.onOpen,
                    icon: const Icon(Icons.open_in_new, size: 18),
                    label: Text(l10n.openSource),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
