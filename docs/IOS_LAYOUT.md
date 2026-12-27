# iOS-strook onder de tabbalk

- **iOS-strook onder de tabbalk**: in de beginscherm-app (status-bar-style `black-translucent`) is het webvenster op
  iOS 26 1 statusbalk (59pt) korter dan het scherm (WebKit 301108), maar alleen zolang de pagina niet hoger is dan
  dat venster. Fix (`css/styles.css`, standalone): `html { min-height: min(100lvh, calc(100% + env(safe-area-inset-top))) }`.
  Werkt niet: body/tabbalk uitrekken (iOS tekent niet voorbij de korte rand → labels afgeknipt), `black` status bar.
  Vangnet: `html.ios-short` zet `--safe-b` op 0 als het venster toch kort blijft. Schermmaten onderaan Instellingen.
