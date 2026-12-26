class Citation {
  const Citation({
    required this.marker,
    required this.documentId,
    required this.title,
    required this.page,
    required this.snippet,
  });

  final int marker;
  final String documentId;
  final String title;
  final int? page;
  final String snippet;

  factory Citation.fromJson(Map<String, dynamic> json) {
    return Citation(
      marker: (json['marker'] as num?)?.toInt() ?? 0,
      documentId: json['documentId'] as String? ?? '',
      title: json['title'] as String? ?? '',
      page: (json['page'] as num?)?.toInt(),
      snippet: json['snippet'] as String? ?? '',
    );
  }
}

List<Citation> citationsFromJson(Object? raw) {
  if (raw is! List) return const [];
  return [
    for (final item in raw)
      if (item is Map) Citation.fromJson(Map<String, dynamic>.from(item)),
  ];
}
