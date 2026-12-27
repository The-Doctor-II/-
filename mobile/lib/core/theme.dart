import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Colors sampled from https://aau.edu.sd
const aauBlue = Color(0xFF0065A1);
const aauYellow = Color(0xFFFBE92A);
const _ink = Color(0xFF444444);

ThemeData buildAppTheme(Brightness brightness) {
  final light = brightness == Brightness.light;
  var scheme = ColorScheme.fromSeed(seedColor: aauBlue, brightness: brightness);
  if (light) {
    scheme = scheme.copyWith(
      primary: aauBlue,
      onPrimary: Colors.white,
      surface: const Color(0xFFF8FAFC),
    );
  }
  final base = ThemeData(useMaterial3: true, colorScheme: scheme);
  final textTheme = GoogleFonts.cairoTextTheme(base.textTheme);
  const radius = BorderRadius.all(Radius.circular(10));
  const shape = RoundedRectangleBorder(borderRadius: radius);
  final bar = light ? Colors.white : scheme.surface;
  final ink = light ? _ink : scheme.onSurface;

  WidgetStateProperty<IconThemeData> navIcons() => WidgetStateProperty.resolveWith(
        (states) => IconThemeData(
          color: states.contains(WidgetState.selected) ? scheme.onPrimary : ink,
        ),
      );

  return base.copyWith(
    textTheme: textTheme,
    primaryTextTheme: textTheme,
    // White header with a blue band, like the site's top bar.
    appBarTheme: AppBarTheme(
      backgroundColor: bar,
      foregroundColor: ink,
      centerTitle: false,
      toolbarHeight: 68,
      elevation: 2,
      scrolledUnderElevation: 2,
      shadowColor: const Color(0x33000000),
      surfaceTintColor: Colors.transparent,
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: bar,
      indicatorColor: scheme.primary,
      indicatorShape: shape,
      iconTheme: navIcons(),
      labelTextStyle: WidgetStatePropertyAll(
        textTheme.labelMedium?.copyWith(color: ink),
      ),
    ),
    navigationRailTheme: NavigationRailThemeData(
      backgroundColor: bar,
      indicatorColor: scheme.primary,
      indicatorShape: shape,
      selectedIconTheme: IconThemeData(color: scheme.onPrimary),
      unselectedIconTheme: IconThemeData(color: ink),
      selectedLabelTextStyle: textTheme.labelMedium?.copyWith(color: scheme.primary),
      unselectedLabelTextStyle: textTheme.labelMedium?.copyWith(color: ink),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(shape: shape, minimumSize: const Size(64, 48)),
    ),
    cardTheme: CardThemeData(
      color: light ? Colors.white : null,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(16))),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: light ? Colors.white : null,
      shape: shape,
      side: BorderSide(color: scheme.outlineVariant),
    ),
    inputDecorationTheme: const InputDecorationTheme(
      border: OutlineInputBorder(borderRadius: radius),
    ),
  );
}
