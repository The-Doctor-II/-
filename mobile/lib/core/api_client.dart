import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http_parser/http_parser.dart';

import '../features/chat/models/message.dart';
import '../features/chat/models/records.dart';
import 'config.dart';
import 'supabase_client.dart';

final apiProvider = Provider<UniversityApi>((ref) {
  final dio = Dio(
    BaseOptions(
      baseUrl: AppConfig.apiBaseUrl,
      connectTimeout: const Duration(seconds: 20),
      receiveTimeout: const Duration(seconds: 120),
    ),
  );
  dio.interceptors.add(
    InterceptorsWrapper(
      onRequest: (options, handler) {
        final token = currentAccessToken();
        if (token != null) {
          options.headers['Authorization'] = 'Bearer $token';
        }
        handler.next(options);
      },
      onError: (error, handler) async {
        if (error.response?.statusCode == 401) {
          await signOutFromExpiredSession();
        }
        handler.next(error);
      },
    ),
  );
  ref.onDispose(dio.close);
  return ApiClient(dio);
});

abstract class UniversityApi {
  Future<ChatReply> sendMessage({required String message, String? sessionId});
  Future<SessionPage> listSessions({int limit = 30, String? before});
  Future<SessionDetail> getSession(String id);
  Future<void> deleteSession(String id);
  Future<void> deleteAllSessions();
  Future<String> documentUrl(String id, {int? page});
  Future<List<DocumentItem>> listDocuments();
  Future<DocumentItem> uploadDocument({
    required String title,
    required Uint8List bytes,
    required String filename,
  });
  Future<DocumentItem> updateDocument({
    required String id,
    String? title,
    Uint8List? bytes,
    String? filename,
  });
  Future<DocumentItem> reindexDocument(String id);
  Future<void> deleteDocument(String id);
}

class ApiException implements Exception {
  ApiException(this.message, {this.statusCode});

  final String message;
  final int? statusCode;

  @override
  String toString() => message;
}

class ApiClient implements UniversityApi {
  ApiClient(this._dio);

  final Dio _dio;

  @override
  Future<ChatReply> sendMessage({
    required String message,
    String? sessionId,
  }) {
    return _guard(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/api/chat',
        data: {
          'message': message,
          if (sessionId != null) 'sessionId': sessionId,
        },
      );
      return ChatReply.fromJson(response.data ?? {});
    });
  }

  @override
  Future<SessionPage> listSessions({int limit = 30, String? before}) {
    return _guard(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/api/sessions',
        queryParameters: {
          'limit': limit,
          if (before != null) 'before': before,
        },
      );
      return SessionPage.fromJson(response.data ?? {});
    });
  }

  @override
  Future<SessionDetail> getSession(String id) {
    return _guard(() async {
      final response = await _dio.get<Map<String, dynamic>>('/api/sessions/$id');
      return SessionDetail.fromJson(response.data ?? {});
    });
  }

  @override
  Future<void> deleteSession(String id) {
    return _guard(() async {
      await _dio.delete<void>('/api/sessions/$id');
    });
  }

  @override
  Future<void> deleteAllSessions() {
    return _guard(() async {
      await _dio.delete<void>('/api/sessions');
    });
  }

  @override
  Future<String> documentUrl(String id, {int? page}) {
    return _guard(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/api/documents/$id/url',
        queryParameters: {if (page != null && page > 0) 'page': page},
      );
      final url = response.data?['url'];
      if (url is! String || url.isEmpty) {
        throw ApiException('source file is not available');
      }
      return url;
    });
  }

  @override
  Future<List<DocumentItem>> listDocuments() {
    return _guard(() async {
      final response = await _dio.get<Map<String, dynamic>>('/api/documents');
      final raw = response.data?['documents'];
      if (raw is! List) return const [];
      return [
        for (final item in raw)
          if (item is Map)
            DocumentItem.fromJson(Map<String, dynamic>.from(item)),
      ];
    });
  }

  @override
  Future<DocumentItem> uploadDocument({
    required String title,
    required Uint8List bytes,
    required String filename,
  }) {
    return _guard(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/api/documents',
        data: FormData.fromMap({
          'title': title,
          'file': _pdfFile(bytes, filename),
        }),
      );
      return DocumentItem.fromJson(response.data ?? {});
    });
  }

  @override
  Future<DocumentItem> updateDocument({
    required String id,
    String? title,
    Uint8List? bytes,
    String? filename,
  }) {
    return _guard(() async {
      final response = await _dio.put<Map<String, dynamic>>(
        '/api/documents/$id',
        data: FormData.fromMap({
          if (title != null) 'title': title,
          if (bytes != null) 'file': _pdfFile(bytes, filename ?? 'document.pdf'),
        }),
      );
      return DocumentItem.fromJson(response.data ?? {});
    });
  }

  @override
  Future<DocumentItem> reindexDocument(String id) {
    return _guard(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/api/documents/$id/reindex',
      );
      return DocumentItem.fromJson(response.data ?? {});
    });
  }

  @override
  Future<void> deleteDocument(String id) {
    return _guard(() async {
      await _dio.delete<void>('/api/documents/$id');
    });
  }

  MultipartFile _pdfFile(Uint8List bytes, String filename) {
    return MultipartFile.fromBytes(
      bytes,
      filename: filename,
      contentType: MediaType('application', 'pdf'),
    );
  }

  Future<T> _guard<T>(Future<T> Function() run) async {
    try {
      return await run();
    } on DioException catch (error) {
      throw ApiException(_messageOf(error), statusCode: error.response?.statusCode);
    }
  }

  String _messageOf(DioException error) {
    final data = error.response?.data;
    if (data is Map && data['error'] is String) return data['error'] as String;
    if (data is String && data.isNotEmpty) return data;
    return error.message ?? 'Request failed';
  }
}
