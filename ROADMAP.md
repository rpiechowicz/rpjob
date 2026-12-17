# Roadmapa rpjob

Stan na 17.12.2026. Etapy są ułożone w kolejności pracy. Punkt z dopiskiem **(decyzja)** czeka na wybór właściciela,
zanim powstanie kod: najpierw warianty w `design/variants`, potem aplikacja.

## Co już działa

- Aplikacja v2: wejście kodem z maila i zaproszeniem, pierwsze przejście (CV, analiza, wymagania, wyszukiwanie),
  oferty jako kolejka w sekcjach, aplikacje z etapami i notatką, konto.
- Trzy portale: No Fluff Jobs, JustJoin.it i solid.jobs. Pobieranie raz dziennie o 18:00, po nim mail o nowych
  pasujących ofertach (zwykły tekst).
- Czytanie CV i ogłoszeń samymi regułami, bez AI: technologie z pewnością, lata z dat, ogłoszenie czytane po sekcjach,
  rola z tytułu.
- Zmiana, która nie doszła do serwera, jest ponawiana; odrzucona jest zgłaszana, a konto czytane od nowa.
- CI przy każdym pushu na `main` i `develop`: lint i testy backendu, typy i build frontendu.

## Etap 1. Porządek po scaleniu gałęzi (teraz)

`develop` łączy dwie linie pracy z grudnia: widoki i czytanie CV/ofert z jednej, utwardzenie backendu, CI i nowe
wersje paczek z drugiej.

1. Przejść całą aplikację na `develop` w przeglądarce (`design/tools/walk.cjs`) i obejrzeć ruch, szkło i kolejkę ofert.
   Scalenie zmieniło zapis zmian pod wszystkimi widokami i wersje Vite, TypeScript i React Router.
2. Przebudować lokalne kontenery API i workera na scalonym kodzie.
3. Zielone CI na `develop`, potem `develop` → `main`.
4. Porządki **(decyzja)**: stara gałąź `offers-queue-glass-english-routes`, baza `rpjob_v1` sprzed migracji,
   plik `design/variants/oferty-opisy.json` (pełne teksty ogłoszeń, celowo poza repo).

## Etap 2. Trafniejsze dopasowanie ofert

Bez zmian w wyglądzie. Po każdym punkcie `rpjob reparse` i porównanie liczb przed i po na lokalnej bazie.

1. **(zrobione 17.12)** Umiejętności z tekstu wymagań liczone do oceny: każda jak pół tagu, razem najwyżej ćwierć wagi
   tagów, więc tekst rusza ocenę najwyżej o 1 punkt; ogłoszenie bez tagów wymaganych jest oceniane z samego tekstu.
2. **(zrobione 17.12)** Lata doświadczenia tam, gdzie ogłoszenie ich nie podaje (połowa ofert): przyjmowane z poziomu
   stanowiska, Mid 3 lata, Senior i wyżej 5, i liczone w ocenie tak samo jak podane wprost. Junior i staż bez założeń.
   Karta oferty pokazuje nadal tylko lata z ogłoszenia.
3. **(zrobione 17.12)** To samo ogłoszenie z dwóch portali jako jedna oferta: po przeczytaniu stron oferty jednej firmy
   (także nazwanej trochę inaczej, „GFT Poland” i „GFT Polska”) łączy treść, czyli wymagania i zadania zgodne w 90%, gdy
   zgadza się też tytuł albo płaca. Oznaczenia i aplikacje przechodzą na ofertę, która zostaje. Osobno zostają ogłoszenia
   dwóch rekruterów tej samej posady i to samo ogłoszenie po polsku i po angielsku. Ręcznie: `rpjob join`.
4. Benefity czytane z tekstu ogłoszeń JustJoin.it i solid.jobs.
5. CV: lata liczone tak samo w profilu i przy technologiach (dziś 45 miesięcy to „4 lata” i „3 lata”).

## Etap 3. Brakujące stany i widoki

Każdy punkt zaczyna się od projektu **(decyzja)**.

1. Stany puste i błędów, dziś prowizoryczne: brak połączenia z serwerem, widok, który się nie otworzył, zmiana
   niezapisana, wyszukiwanie bez wyników, za dużo prób logowania, odrzucony plik CV.
2. Konto i zaproszenia: widok działa, ale powstał bez makiety.
3. Oferty na telefonie: kolejka w sekcjach jest tylko na desktopie, telefon został przy starym układzie.
4. Maile: kod logowania i mail o nowych ofertach są zwykłym tekstem.
5. Analiza CV: oceny, awanse i pozostałe odczytane fakty nie mają jeszcze miejsca na ekranie.

## Etap 4. Makiety zgodne z aplikacją

Boardy w `design/boards` wciąż pokazują stan sprzed grudnia. Do przeniesienia: brak stopki, widok mieszczący się w oknie,
menu z ikon po lewej, kolejka ofert, szklane kolumny, konto.

## Etap 5. Wdrożenie dla znajomych

W repo nie ma jeszcze konfiguracji wdrożenia. **(decyzja)**: hosting API, workera i frontendu, domena, wysyłka maili
przez Resend, gdzie leżą pliki CV. Potem: środowisko produkcyjne, kopie bazy, pierwsze zaproszenia.

## Świadomie poza planem

- Nowe portale: theprotocol.it, Bulldogjob, it.pracuj.pl i inhire.io zabraniają kopiowania ofert w regulaminach.
- Płatne AI w czytaniu CV i ofert.
- Zawody spoza IT: dopiero gdy IT się sprawdzi.
