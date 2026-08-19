# Echo Wieży

Prototyp gry przeglądarkowej. Jesteś bezcielesnym **echem** uwięzionym w ciemnej
wieży. Nie widzisz nic — poza tym, co na chwilę odsłoni twój puls. Im głośniejszy
puls, tym więcej widzisz... i tym pewniej budzisz **Nasłuchującego**.

Czysty HTML + CSS + JavaScript. Zero zależności, zero bundlera, zero kroku
budowania — pliki są serwowane 1:1, więc działa bezpośrednio na GitHub Pages.

## Sterowanie

| Klawisz | Akcja |
| --- | --- |
| `A` / `D` lub `←` / `→` | ruch w lewo / prawo |
| `W` / `↑` | skok |
| `SPACJA` (przytrzymaj i puść) | puls echa — długość przytrzymania ustala jego kształt |
| mysz | kierunek wąskiego pulsu (bez myszy: kierunek biegu) |
| `R` | restart poziomu |
| `ENTER` | start / następny poziom / ponowna próba |
| `C` | kontynuacja od najdalej osiągniętego poziomu (ekran tytułowy) |

**Trade-off pulsu** (widoczny na paskach `ZASIĘG` i `SZEROKOŚĆ`):

- **krótkie** przytrzymanie → wąski stożek, **daleki** zasięg, **cichy**
- **długie** przytrzymanie → pełne koło, **bliski** zasięg, **GŁOŚNY**

Pasek `GŁOŚNOŚĆ` po prawej pokazuje ile hałasu narobiłeś; czerwona kreska to próg,
powyżej którego Nasłuchujący rusza w stronę ostatniego usłyszanego dźwięku.
Hałasuje też bieganie i twarde lądowanie. Gdy wróg jest blisko, słychać
panoramowane w stereo „bicie serca" — to jedyne ostrzeżenie w ciemności.

**Kolory konturów:**

- cyjan `#0ff` — prawdziwa geometria (platformy, ściany, lina wahadła)
- przygaszona czerwień — **fałszywe echo**: wygląda jak platforma, ale gracz
  przez nią spada. Rozpoznasz je po odcieniu, po opóźnionym zapaleniu się konturu
  i po tym, że gaśnie odrobinę szybciej niż prawdziwe.
- jasny cyjan, pulsujący co ~3 s — wyjście (własna, słaba latarnia)

## Poziomy

**1. SALA WAHADEŁ** — trzy platformy, wahadłowy pomost i jedno fałszywe echo tuż
przy wyjściu. Trasa: platforma startowa → środkowa → wskok na pomost, gdy ten
zatrzymuje się w lewym skrajnym punkcie → przejazd w prawo → skok na platformę
wyjścia. Kusząca półka na lewo od wyjścia jest fałszywa.

**2. STUDNIA KROKÓW** — spirala wąskich platform pnąca się pod sufit. Bez
fałszywych ech; uczy oszczędzania hałasu na długich odcinkach.

**3. CHÓR FAŁSZYWYCH ECH** — cztery fałszywe platformy, dwóch Nasłuchujących.

**4 i dalej** — wieża generuje się sama. Każdy poziom powstaje z ziarna
(`seed`, widocznego w prawym górnym rogu), ma losową nazwę, coraz dłuższą trasę,
więcej fałszywych ech (do 6) i do trzech Nasłuchujących, którzy z każdym poziomem
są odrobinę szybsi. Echo gaśnie tym szybciej, im wyżej w wieży jesteś (2,6 s → 1,9 s).

Postęp zapisuje się w `localStorage`, więc na ekranie tytułowym pojawia się
`C — dalej, poziom N`. Przegrana cofa tylko do początku bieżącego poziomu (`R`).

### Jak powstaje poziom i skąd wiadomo, że da się go przejść

1. Generator prowadzi łańcuch platform od dołu w górę, losując przewyższenie,
   przerwę i szerokość. Każde nowe ogniwo musi przejść dwa testy: model okna
   lądowania (`canReach`) i **symulację lotu** (`traverse`) tą samą fizyką, którą
   liczy `physics()` — łącznie z platformami, które mogą przechwycić skok po drodze.
2. Do gotowego poziomu dokładane są fałszywe echa, wahadła i Nasłuchujący —
   zawsze w miejscach, które nie kolidują z geometrią.
3. Na koniec `validate()` robi przeszukiwanie wszerz po grafie platform
   (połączenia statyczne symulowane, skrajne położenia wahadeł liczone
   geometrycznie). Jeśli wyjście jest nieosiągalne, poziom jest odrzucany i
   losowany od nowa (do 60 prób, potem prosty schodkowy plan awaryjny).

Generowanie jednego poziomu zajmuje ok. 0,5 ms (maks. 3 ms), więc dzieje się to
niezauważalnie przy wczytywaniu.

## Parametry adresu (przydatne do testów)

```
index.html?poziom=12          # start od razu na 12. poziomie
index.html?seed=42            # inne ziarno całej wieży
index.html?seed=42&poziom=7   # konkretny, powtarzalny poziom
```

Ten sam `seed` zawsze daje te same poziomy — można się nimi wymieniać.

## Uruchomienie lokalne

Plików nie da się (sensownie) otworzyć przez `file://` w każdej przeglądarce —
najprościej podnieść lokalny serwer:

```bash
python3 -m http.server 8000
# następnie otwórz http://localhost:8000/
```

Alternatywnie: `npx http-server .` lub rozszerzenie „Live Server" w VS Code.

Dźwięk startuje dopiero po pierwszym kliknięciu / naciśnięciu klawisza — tego
wymagają zasady autoodtwarzania w przeglądarkach.

## Publikacja na GitHub Pages

1. Wypchnij pliki do repozytorium (muszą leżeć w katalogu głównym gałęzi).
2. W repozytorium wejdź w **Settings → Pages**.
3. W sekcji **Build and deployment** ustaw **Source: Deploy from a branch**.
4. Wybierz **Branch: `main`** oraz folder **`/ (root)`** i kliknij **Save**.
5. Po chwili strona będzie dostępna pod adresem
   `https://<użytkownik>.github.io/<nazwa-repo>/`.

Uwagi:

- Wszystkie ścieżki w `index.html` są **względne** (`style.css`, `game.js`),
  więc gra działa zarówno lokalnie, jak i w podkatalogu `/<nazwa-repo>/`.
- W katalogu głównym jest pusty plik **`.nojekyll`** — dzięki niemu GitHub Pages
  serwuje pliki bez przepuszczania ich przez Jekyll.
- Jeśli pracujesz na gałęzi innej niż `main` (np. `claude/...`), wybierz ją w
  kroku 4 albo najpierw scal zmiany do `main`.

## Pliki

```
index.html   # kanwa 960×540 + pasek podpowiedzi
style.css    # czarne tło, wyśrodkowanie, skalowanie
game.js      # cała gra: pętla, fizyka, echo, dźwięk, wrogowie, generator poziomów, HUD
.nojekyll    # wyłącza Jekyll na GitHub Pages
```

## Jak to działa w środku (skrót)

- **Geometria jako próbki.** Każda krawędź poziomu jest rozdrobniona na punkty co
  ~7 px. Puls to rozszerzający się okrąg (albo wycinek okręgu); punkt, przez który
  przejdzie czoło fali, dostaje znacznik czasu i gaśnie przez ~2,6 s. Rysowane są
  tylko te punkty, które jeszcze się świecą — reszta ekranu zostaje czarna.
- **Drżenie linii** rośnie w miarę gaśnięcia konturu, więc pamięć o pomieszczeniu
  robi się coraz mniej pewna.
- **Ruchomy pomost i lina** mają próbki w lokalnym układzie współrzędnych,
  transformowane przy rysowaniu — odsłonięty kontur wędruje razem z pomostem.
- **Wszystkie platformy są jednokierunkowe** (wskakuje się na nie od dołu,
  bez uderzania głową w spód) — dzięki temu generator może stawiać je piętrowo.
- **Fałszywe echa** to zwykłe platformy z flagą `fake: true` w `LEVEL.statics`:
  są pomijane przy kolizjach, a przy rysowaniu dostają czerwony odcień i
  opóźnienie `FAKE_DELAY`. W pełnej grze wystarczy nie ustawiać tej flagi na
  poziomach 1–2 i włączyć ją od 3. poziomu.
- **Dźwięk** to Web Audio: oscylator sinusoidalny z obwiednią i sprzężonym
  opóźnieniem (pogłos wieży). Wysokość „pingu" spada wraz z długością pulsu.

## Dalsze kroki

Ręczne poziomy siedzą w tablicy `HAND` w `game.js` (`statics`, `pends`, `exit`,
`enemies`, `startIdx`, `goalIdx`) — dopisanie czwartego to dodanie jednego wpisu;
generator przejmuje pałeczkę dopiero za ostatnim ręcznym poziomem. Parametry
trudności generatora (długość trasy, liczba fałszywych ech, wahadeł i wrogów)
są zebrane w `tryGenerate()`.
