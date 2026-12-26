import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../chat/models/records.dart';

class DocumentsState {
  const DocumentsState({
    this.documents = const [],
    this.loading = false,
    this.busy = false,
    this.error,
  });

  final List<DocumentItem> documents;
  final bool loading;
  final bool busy;
  final String? error;

  int get chunkTotal =>
      documents.fold(0, (sum, item) => sum + (item.chunkCount ?? 0));

  int get failedTotal => documents.where((item) => item.isFailed).length;

  DocumentsState copyWith({
    List<DocumentItem>? documents,
    bool? loading,
    bool? busy,
    String? error,
    bool clearError = false,
  }) {
    return DocumentsState(
      documents: documents ?? this.documents,
      loading: loading ?? this.loading,
      busy: busy ?? this.busy,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

class DocumentsController extends Notifier<DocumentsState> {
  Timer? _poll;
  bool _refreshing = false;

  @override
  DocumentsState build() {
    ref.onDispose(() => _poll?.cancel());
    return const DocumentsState(loading: true);
  }

  Future<void> refresh({bool silent = false}) async {
    if (_refreshing) return;
    _refreshing = true;
    if (!silent) state = state.copyWith(loading: true, clearError: true);
    try {
      final documents = await ref.read(apiProvider).listDocuments();
      state = state.copyWith(documents: documents, loading: false, clearError: true);
      _syncPoll(documents);
    } on ApiException catch (error) {
      state = state.copyWith(loading: false, error: error.message);
    } finally {
      _refreshing = false;
    }
  }

  Future<bool> upload({
    required String title,
    required Uint8List bytes,
    required String filename,
  }) {
    return _run(() async {
      final created = await ref.read(apiProvider).uploadDocument(
            title: title,
            bytes: bytes,
            filename: filename,
          );
      _upsert(created);
    });
  }

  Future<bool> rename(String id, String title) {
    return _run(() async {
      final updated = await ref.read(apiProvider).updateDocument(id: id, title: title);
      _upsert(updated);
    });
  }

  Future<bool> replace({
    required String id,
    required Uint8List bytes,
    required String filename,
    String? title,
  }) {
    return _run(() async {
      final updated = await ref.read(apiProvider).updateDocument(
            id: id,
            title: title,
            bytes: bytes,
            filename: filename,
          );
      _upsert(updated);
    });
  }

  Future<bool> reindex(String id) {
    return _run(() async {
      final updated = await ref.read(apiProvider).reindexDocument(id);
      _upsert(updated);
    });
  }

  Future<bool> delete(String id) {
    return _run(() async {
      await ref.read(apiProvider).deleteDocument(id);
      final next = [for (final item in state.documents) if (item.id != id) item];
      state = state.copyWith(documents: next);
      _syncPoll(next);
    });
  }

  Future<bool> _run(Future<void> Function() action) async {
    state = state.copyWith(busy: true, clearError: true);
    try {
      await action();
      state = state.copyWith(busy: false);
      return true;
    } on ApiException catch (error) {
      state = state.copyWith(busy: false, error: error.message);
      return false;
    }
  }

  void _upsert(DocumentItem item) {
    final next = [
      item,
      for (final existing in state.documents)
        if (existing.id != item.id) existing,
    ];
    state = state.copyWith(documents: next, clearError: true);
    _syncPoll(next);
  }

  void _syncPoll(List<DocumentItem> documents) {
    final processing = documents.any((item) => item.isProcessing);
    if (processing && _poll == null) {
      _poll = Timer.periodic(const Duration(seconds: 3), (_) {
        refresh(silent: true);
      });
    } else if (!processing) {
      _poll?.cancel();
      _poll = null;
    }
  }
}

final documentsControllerProvider =
    NotifierProvider<DocumentsController, DocumentsState>(
  DocumentsController.new,
);
