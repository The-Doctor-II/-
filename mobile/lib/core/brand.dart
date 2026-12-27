import 'package:flutter/material.dart';

import 'theme.dart';

/// Soft blue shadow, as on the student portal's cards.
const aauShadow = [
  BoxShadow(color: Color(0x1F0065A1), blurRadius: 18, offset: Offset(0, 6)),
];

const aauGradient = LinearGradient(colors: [Color(0xFF1B7BB5), aauBlue]);

/// Rounded gradient square holding a white icon.
class IconTile extends StatelessWidget {
  const IconTile(this.icon, {super.key, this.size = 40});

  final IconData icon;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        gradient: aauGradient,
        borderRadius: BorderRadius.circular(size / 4),
        boxShadow: aauShadow,
      ),
      child: Icon(icon, color: Colors.white, size: size * 0.55),
    );
  }
}

/// Logo, university name and page name, like the portal header.
class BrandTitle extends StatelessWidget {
  const BrandTitle(this.subtitle, {super.key});

  final String subtitle;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final arabic = Localizations.localeOf(context).languageCode == 'ar';
    return Row(
      children: [
        Image.network(
          'https://aau.edu.sd/Modules/Home/images/logo1.png',
          height: 40,
          webHtmlElementStrategy: WebHtmlElementStrategy.prefer,
          width: 40,
          errorBuilder: (_, __, ___) => const IconTile(Icons.school_outlined),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                arabic ? 'جامعة الزعيم الأزهري' : 'Alzaiem Alazhari University',
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
              Text(
                subtitle,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.primary),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
