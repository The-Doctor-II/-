import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/feedback.dart';
import '../../core/format.dart';
import '../../l10n/app_localizations.dart';
import '../chat/models/records.dart';
import 'documents_controller.dart';

bool looksLikePdf(Uint8List bytes) {
  if (bytes.length < 5) return false;
  return String.fromCharCodes(bytes.sublist(0, 5)) == '%PDF-';
}

class DocumentsScreen extends ConsumerStatefulWidget {
  const DocumentsScreen({super.key});

  @override
  ConsumerState<DocumentsScreen> createState() => _DocumentsScreenState();
}

class _DocumentsScreenState extends ConsumerState<DocumentsScreen> {
  var _query = '';

  @override
  void initState() {
    super.initState();
    Future.microtask(() => ref.read(documentsControllerProvider.notifier).refresh());
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final docs = ref.watch(documentsControllerProvider);
    final wide = MediaQuery.sizeOf(context).width >= 900;
    final filtered = [
      for (final item in docs.documents)
        if (item.title.toLowerCase().contains(_query.trim().toLowerCase())) item,
    ];

    return Scaffold(
      appBar: AppBar(title: Text(l10n.documents)),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: docs.busy ? null : () => _upload(context),
        icon: const Icon(Icons.upload_file),
        label: Text(l10n.upload),
      ),
      body: docs.loading && docs.documents.isEmpty
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: () => ref.read(documentsControllerProvider.notifier).refresh(),
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
                children: [
                  if (docs.error != null)
                    Card(
                      color: Theme.of(context).colorScheme.errorContainer,
                      child: ListTile(
                        title: Text(docs.error!),
                        trailing: TextButton(
                          onPressed: () =>
                              ref.read(documentsControllerProvider.notifier).refresh(),
                          child: Text(l10n.retry),
                        ),
                      ),
                    ),
                  Wrap(
                    spacing: 12,
                    runSpacing: 12,
                    children: [
                      _Stat(label: l10n.statDocuments, value: '${docs.documents.length}'),
                      _Stat(label: l10n.statChunks, value: '${docs.chunkTotal}'),
                      _Stat(label: l10n.statFailed, value: '${docs.failedTotal}'),
                    ],
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.search),
                      hintText: l10n.search,
                    ),
                    onChanged: (value) => setState(() => _query = value),
                  ),
                  const SizedBox(height: 16),
                  if (filtered.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 32),
                      child: Center(child: Text(l10n.noDocuments)),
                    )
                  else if (wide)
                    _DocumentTable(documents: filtered)
                  else
                    for (final item in filtered) _DocumentCard(document: item),
                ],
              ),
            ),
    );
  }

  Future<void> _upload(BuildContext context) async {
    final result = await showDialog<_UploadRequest>(
      context: context,
      builder: (context) => const _UploadDialog(),
    );
    if (result == null || !context.mounted) return;
    final ok = await ref.read(documentsControllerProvider.notifier).upload(
          title: result.title,
          bytes: result.bytes,
          filename: result.filename,
        );
    if (!ok && context.mounted) {
      final error = ref.read(documentsControllerProvider).error;
      if (error != null) showMessage(context, error);
    }
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 160,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(value, style: Theme.of(context).textTheme.headlineSmall),
              Text(label),
            ],
          ),
        ),
      ),
    );
  }
}

class _DocumentTable extends StatelessWidget {
  const _DocumentTable({required this.documents});

  final List<DocumentItem> documents;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final locale = Localizations.localeOf(context).languageCode;
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: DataTable(
        columns: [
          DataColumn(label: Text(l10n.titleLabel)),
          DataColumn(label: Text(l10n.pages)),
          DataColumn(label: Text(l10n.chunks)),
          DataColumn(label: Text(l10n.updated)),
          DataColumn(label: Text(l10n.status)),
          DataColumn(label: Icon(Icons.more_horiz, size: 18)),
        ],
        rows: [
          for (final item in documents)
            DataRow(
              cells: [
                DataCell(SizedBox(width: 240, child: Text(item.title))),
                DataCell(Text('${item.pageCount ?? l10n.dash}')),
                DataCell(Text('${item.chunkCount ?? l10n.dash}')),
                DataCell(Text(formatStamp(item.updatedAt, locale))),
                DataCell(_StatusChip(document: item)),
                DataCell(_DocumentActions(document: item)),
              ],
            ),
        ],
      ),
    );
  }
}

class _DocumentCard extends StatelessWidget {
  const _DocumentCard({required this.document});

  final DocumentItem document;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final locale = Localizations.localeOf(context).languageCode;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text(document.title, style: Theme.of(context).textTheme.titleMedium)),
                _DocumentActions(document: document),
              ],
            ),
            const SizedBox(height: 8),
            _StatusChip(document: document),
            if (document.error != null) ...[
              const SizedBox(height: 8),
              Text(document.error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ],
            const SizedBox(height: 8),
            Text(
              '${l10n.pages}: ${document.pageCount ?? l10n.dash} · ${l10n.chunks}: ${document.chunkCount ?? l10n.dash}',
            ),
            Text('${l10n.updated}: ${formatStamp(document.updatedAt, locale)}'),
          ],
        ),
      ),
    );
  }
}

class _StatusChip extends StatelessWidget {
  const _StatusChip({required this.document});

  final DocumentItem document;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final scheme = Theme.of(context).colorScheme;
    final (label, color) = switch (document.status) {
      'processing' => (l10n.statusProcessing, scheme.tertiary),
      'failed' => (l10n.statusFailed, scheme.error),
      _ => (l10n.statusReady, scheme.primary),
    };
    return Chip(
      label: Text(label),
      side: BorderSide(color: color),
    );
  }
}

class _DocumentActions extends ConsumerWidget {
  const _DocumentActions({required this.document});

  final DocumentItem document;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final busy = ref.watch(documentsControllerProvider).busy;
    return PopupMenuButton<String>(
      enabled: !busy,
      onSelected: (value) => _run(context, ref, value),
      itemBuilder: (context) => [
        PopupMenuItem(value: 'rename', child: Text(l10n.rename)),
        PopupMenuItem(value: 'replace', child: Text(l10n.replace)),
        PopupMenuItem(value: 'reindex', child: Text(l10n.reindex)),
        PopupMenuItem(value: 'delete', child: Text(l10n.delete)),
      ],
    );
  }

  Future<void> _run(BuildContext context, WidgetRef ref, String action) async {
    final l10n = AppLocalizations.of(context);
    final controller = ref.read(documentsControllerProvider.notifier);
    switch (action) {
      case 'rename':
        final title = await showDialog<String>(
          context: context,
          builder: (context) => _RenameDialog(initial: document.title),
        );
        if (title == null) return;
        await controller.rename(document.id, title);
      case 'replace':
        final ok = await confirm(
          context,
          title: l10n.replaceTitle,
          body: l10n.replaceBody,
          confirmLabel: l10n.replace,
          cancelLabel: l10n.cancel,
        );
        if (!ok || !context.mounted) return;
        final file = await _pickPdf(context);
        if (file == null) return;
        await controller.replace(id: document.id, bytes: file.$1, filename: file.$2);
      case 'reindex':
        final ok = await confirm(
          context,
          title: l10n.reindexTitle,
          body: l10n.reindexBody,
          confirmLabel: l10n.reindex,
          cancelLabel: l10n.cancel,
        );
        if (!ok) return;
        await controller.reindex(document.id);
      case 'delete':
        final ok = await confirm(
          context,
          title: l10n.deleteDocumentTitle,
          body: l10n.deleteDocumentBody,
          confirmLabel: l10n.delete,
          cancelLabel: l10n.cancel,
          destructive: true,
        );
        if (!ok) return;
        await controller.delete(document.id);
    }
    if (context.mounted) {
      final error = ref.read(documentsControllerProvider).error;
      if (error != null) showMessage(context, error);
    }
  }
}

class _UploadRequest {
  const _UploadRequest(this.title, this.bytes, this.filename);

  final String title;
  final Uint8List bytes;
  final String filename;
}

class _UploadDialog extends StatefulWidget {
  const _UploadDialog();

  @override
  State<_UploadDialog> createState() => _UploadDialogState();
}

class _UploadDialogState extends State<_UploadDialog> {
  final _title = TextEditingController();
  Uint8List? _bytes;
  String? _filename;
  String? _error;

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return AlertDialog(
      title: Text(l10n.upload),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: _title,
            decoration: InputDecoration(labelText: l10n.titleLabel),
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: () async {
              final file = await _pickPdf(context);
              if (file == null) return;
              setState(() {
                _bytes = file.$1;
                _filename = file.$2;
                _error = null;
              });
            },
            icon: const Icon(Icons.picture_as_pdf_outlined),
            label: Text(_filename ?? l10n.pickPdf),
          ),
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
        ],
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: Text(l10n.cancel)),
        FilledButton(
          onPressed: () {
            final title = _title.text.trim();
            if (title.isEmpty) {
              setState(() => _error = l10n.titleRequired);
              return;
            }
            if (_bytes == null || _filename == null) {
              setState(() => _error = l10n.pdfRequired);
              return;
            }
            Navigator.pop(context, _UploadRequest(title, _bytes!, _filename!));
          },
          child: Text(l10n.upload),
        ),
      ],
    );
  }
}

class _RenameDialog extends StatefulWidget {
  const _RenameDialog({required this.initial});

  final String initial;

  @override
  State<_RenameDialog> createState() => _RenameDialogState();
}

class _RenameDialogState extends State<_RenameDialog> {
  late final TextEditingController _title = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return AlertDialog(
      title: Text(l10n.rename),
      content: TextField(
        controller: _title,
        decoration: InputDecoration(labelText: l10n.titleLabel),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: Text(l10n.cancel)),
        FilledButton(
          onPressed: () {
            final title = _title.text.trim();
            if (title.isEmpty) return;
            Navigator.pop(context, title);
          },
          child: Text(l10n.save),
        ),
      ],
    );
  }
}

Future<(Uint8List, String)?> _pickPdf(BuildContext context) async {
  final l10n = AppLocalizations.of(context);
  final result = await FilePicker.platform.pickFiles(
    type: FileType.custom,
    allowedExtensions: const ['pdf'],
    withData: true,
  );
  if (result == null || result.files.isEmpty) return null;
  final file = result.files.single;
  final bytes = file.bytes;
  if (bytes == null) {
    if (context.mounted) showMessage(context, l10n.pdfRequired);
    return null;
  }
  if (!looksLikePdf(bytes)) {
    if (context.mounted) showMessage(context, l10n.notPdf);
    return null;
  }
  return (bytes, file.name);
}
