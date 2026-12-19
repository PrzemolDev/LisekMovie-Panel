<script>
	import Status from '#lib/components/Status.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { FAQ, GLOSSARY } from '#lib/glossary.js';
	import { ADVANCED_ADDS } from '#lib/prefs.js';
	let q = $state('');
	const g = $derived(GLOSSARY.filter(([t, d, e]) => !q || (t + d + e).toLowerCase().includes(q.toLowerCase())));
</script>

<svelte:head><title>Pomoc · LisekMovie Panel</title></svelte:head>

<section class="section">
	<h1>Pomoc</h1>
	<p class="lede">Wszystko, co trzeba wiedzieć, żeby korzystać z panelu, bez znajomości programowania.</p>
</section>

<section class="section">
	<h2>Co znaczą kolory i znaczki</h2>
	<p class="small mute">Stan zawsze ma ikonę i słowo, nie tylko kolor.</p>
	<dl class="legend card">
		<dt><Status s="ok" /></dt><dd>Wszystko OK, nic nie musisz robić.</dd>
		<dt><Status s="warn" text="uwaga" /> <Status s="cancelled" /></dt><dd>Uwaga, ale to nie błąd w programie (np. GitHub nie dał maszyny). Zwykle wystarczy ponowić.</dd>
		<dt><Status s="bad" /></dt><dd>Coś się zepsuło, trzeba sprawdzić. Przy każdym błędzie jest opis i podpowiedź, co dalej.</dd>
		<dt><Status s="run" /></dt><dd>Właśnie trwa. Panel sam pokaże wynik.</dd>
		<dt><Status s="queued" /></dt><dd>Czeka na wolną maszynę GitHuba.</dd>
		<dt><Status s="skipped" /></dt><dd>Niepotrzebne tym razem, np. pakowanie, gdy nie ma wydania.</dd>
		<dt class="ic"><Icon name="bot" size={18} /> / <Icon name="user" size={18} /></dt><dd>Zmianę w kodzie zrobił Claude / człowiek.</dd>
		<dt class="ic"><Icon name="pause" size={18} /></dt><dd>Akcja przerywa oglądanie (np. restart serwera). Zawsze pyta o potwierdzenie.</dd>
		<dt class="ic"><Icon name="lock" size={18} /></dt><dd>Przycisk jest teraz zablokowany. Pod nim jest powód i co zrobić, żeby go odblokować.</dd>
		<dt class="ic"><span class="q">?</span></dt><dd>Najedź myszką, dotknij albo naciśnij Enter, żeby zobaczyć wyjaśnienie.</dd>
	</dl>
</section>

<section class="section" id="tryby">
	<h2>Tryb Prosty i Zaawansowany</h2>
	<p class="small mute">Przełącznik jest na dole paska bocznego, a na telefonie w menu „Więcej”. Prosty pokazuje werdykty, najważniejsze liczby i podpowiedzi. Zaawansowany pokazuje to samo plus:</p>
	<dl class="legend card">{#each ADVANCED_ADDS as [where, what]}<dt>{where}</dt><dd>{what}</dd>{/each}</dl>
</section>

<section class="section" id="maszyna">
	<h2>Maszyna serwera: krok po kroku</h2>
	<p class="small mute">Zakładka „Maszyna” pokazuje komputer, na którym działa serwer LisekMovie, i pozwala go obsługiwać bez terminala.</p>
	<details class="card" open>
		<summary>Na czerwono: „Ostatnia aktualizacja serwera się nie udała”</summary>
		<ol>
			<li>Kliknij <b>Pokaż przyczynę i napraw</b> przy alercie. Panel przeczyta log aktualizacji i napisze prostymi słowami, co poszło źle.</li>
			<li>Pod opisem jest przycisk naprawy, np. <b>Zwolnij miejsce na dysku</b>, <b>Odłóż lokalne zmiany</b> albo <b>Zaktualizuj oszczędnie</b>. Kliknij go i potwierdź.</li>
			<li>Potem kliknij <b>Zaktualizuj serwer</b> jeszcze raz. Log pokazuje się na żywo pod kafelkami.</li>
			<li>Gdy przyczyna to błąd w kodzie, kliknij <b>Skopiuj dla Claude’a</b> i wklej to Claude’owi. Serwer dalej działa na starej wersji.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Na czerwono: „Dysk prawie pełny”</summary>
		<ol>
			<li>Wejdź w <b>Maszyna → Dysk</b> i kliknij <b>Sprawdź, co zajmuje miejsce</b> (kilka sekund do minuty).</li>
			<li>Na liście „Co można bezpiecznie usunąć” zaznacz pozycje z zielonym znaczkiem <b>bezpieczne</b>. Przy każdej jest rozmiar i opis.</li>
			<li>Kliknij <b>Usuń zaznaczone</b>, przeczytaj podsumowanie i potwierdź. Przy pozycjach systemowych panel poprosi o kod 2FA.</li>
			<li>„Cały folder kompilacji” zwalnia najwięcej, ale następna aktualizacja potrwa wtedy dużo dłużej. Wybierz go, gdy samo bezpieczne sprzątanie nie wystarczy.</li>
		</ol>
		<p class="small">Filmy, seriale, muzyka i inne pliki biblioteki nigdy nie są na tej liście. Panel ich sam nie usuwa.</p>
	</details>
	<details class="card">
		<summary>Na czerwono: „Usługa systemowa z błędem”</summary>
		<ol>
			<li>Wejdź w <b>Maszyna → Usługi</b>. Przy każdej usłudze z błędem jest jej prosta nazwa, opis i fragment logu z przyczyną.</li>
			<li><b>Uruchom ponownie</b> próbuje jeszcze raz. <b>Ukryj błąd</b> czyści czerwony znaczek, gdy usługa nie jest ważna albo problem już minął.</li>
			<li><b>Wyłącz usługę</b> jest dla usług, które ciągle się psują i nie są potrzebne. Wymaga kodu 2FA. Usług potrzebnych do połączenia z maszyną panel nie wyłączy.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Logi serwera i usług</summary>
		<p>Na dole strony „Maszyna” są zakładki z logiem serwera i logiem aktualizacji. Przewijają się na żywo. Możesz szukać słowa, pokazać tylko błędy albo pobrać log jako plik.</p>
	</details>
	<details class="card">
		<summary>Kopia bazy danych i przywracanie</summary>
		<ol>
			<li>Wejdź w <b>Maszyna → Serwer</b>. W „Kopie bazy danych” widać, kiedy była ostatnia kopia. Aktualizacja serwera sama robi kopię przed każdą zmianą.</li>
			<li><b>Zrób kopię teraz</b> zapisuje całą bazę (konta, biblioteki, postęp oglądania) w jednym pliku na maszynie. Serwer działa dalej.</li>
			<li><b>Przywróć</b> cofa bazę do stanu z tej kopii. Wymaga kodu 2FA. Najpierw panel robi kopię obecnej bazy, więc da się to cofnąć. Na minutę lub dwie serwer jest wyłączony.</li>
			<li>Jeśli przywracanie się nie uda, baza zostaje dokładnie taka, jak przed nim.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Ustawienia serwera</summary>
		<p>W <b>Maszyna → Serwer → Ustawienia serwera</b> zmienisz m.in. szczegółowość logów i strefę czasową. Kliknij <b>Pokaż, co się zmieni</b>, sprawdź listę zmian i zapisz. Serwer uruchomi się ponownie. <b>Cofnij ostatnią zmianę</b> przywraca poprzednie ustawienia. Hasła i klucze serwera nigdy nie trafiają do panelu.</p>
	</details>
	<details class="card">
		<summary>Aktualizacje systemu i restart maszyny</summary>
		<ol>
			<li>W <b>Maszyna → System</b> widać aktualizacje programów systemowych. Te oznaczone „bezpieczeństwo” instaluj szybko: <b>Zainstaluj aktualizacje bezpieczeństwa</b>.</li>
			<li>Gdy panel napisze, że po aktualizacjach trzeba uruchomić maszynę ponownie, użyj <b>Zaplanuj o godzinie…</b> i wybierz noc, np. 04:00. Do tego czasu możesz to anulować.</li>
			<li><b>Wyłącz maszynę</b> wyłącza komputer na dobre: włączyć go można tylko przyciskiem na komputerze (albo przez Wake-on-LAN, jeśli jest włączony).</li>
			<li>Niżej, w <b>Ustawienia zasilania</b>, są bateria i zasilacz oraz, jeśli maszyna to laptop, co ma się dziać po zamknięciu klapy. Dla serwera wybierz <b>Nic nie rób</b>. Komputer stacjonarny nie ma tych pól.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Kopia całej maszyny (na wypadek awarii albo przeprowadzki)</summary>
		<ol>
			<li>Podłącz dysk USB do maszyny. W <b>Maszyna → System → Kopia ustawień maszyny</b> kliknij <b>Zrób kopię teraz</b> i wybierz ten dysk.</li>
			<li>Kliknij <b>Sprawdź, czy kompletna</b>: panel rozpakuje kopię na próbę i sprawdzi każdy plik.</li>
			<li>W kopii są ustawienia serwera, baza danych i ustawienia systemu. Są w niej też hasła serwera, dlatego nie da się jej pobrać przez przeglądarkę. Trzymaj dysk w bezpiecznym miejscu.</li>
			<li>W <b>Harmonogramie</b> możesz ustawić, żeby kopia robiła się sama, np. w każdą niedzielę.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Zadania o stałej porze i strażnik serwera</summary>
		<ol>
			<li>W <b>Maszyna → Harmonogram</b> przy zadaniu (np. <b>Kopia bazy danych</b>) kliknij <b>Włącz</b>, zaznacz dni (żaden = codziennie) i godzinę, np. 04:00. Maszyna zrobi to sama, nawet gdy panel jest wyłączony.</li>
			<li>Ponowne uruchomienie i aktualizacja serwera czekają, aż nikt nie ogląda (najdłużej 2 godziny). Jeśli ktoś ogląda dłużej, zadanie jest pomijane do następnego razu.</li>
			<li><b>Strażnik serwera</b> uruchamia serwer ponownie, gdy ten padnie. Jeśli serwer pada raz za razem, strażnik przestaje próbować, a panel wysyła alarm.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Pliki na maszynie: wgrywanie, porządki i kosz</summary>
		<ol>
			<li><b>Maszyna → Pliki</b> pokazuje tylko dozwolone foldery: foldery bibliotek z ustawień serwera, folder <b>Wgrane pliki</b> i kopie bazy. Nigdzie indziej panel nie zajrzy.</li>
			<li>Żeby dodać film: wejdź do folderu, kliknij <b>Wgraj pliki</b> albo przeciągnij pliki z komputera. Pasek pokazuje postęp. Największy plik to 50 GB.</li>
			<li><b>Do kosza</b> niczego nie kasuje: plik trafia do ukrytego kosza w tym samym folderze i serwer przestaje go widzieć. W sekcji <b>Kosz</b> kliknij <b>Przywróć</b>, a wróci na stare miejsce. Pliki z biblioteki wyrzuca tylko administrator, z zaznaczonym potwierdzeniem i kodem 2FA.</li>
			<li><b>Usuń na zawsze</b> to jedyne prawdziwe usuwanie. Panel nigdy nie opróżnia kosza sam.</li>
			<li>Jeśli serwer nie widzi wgranego filmu, kliknij <b>Sprawdź uprawnienia</b>. Gdy „Serwer może tu czytać” to „nie”, kliknij <b>Napraw uprawnienia</b>.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Terminal (dla zaawansowanych)</summary>
		<ol>
			<li>Terminal jest domyślnie wyłączony. Włącza go administrator: na komputerze z panelem <code>npm run host-setup -- --terminal</code>, potem <code>PANEL_TERMINAL=1</code> w pliku <code>.env</code> i ponowne uruchomienie panelu.</li>
			<li>Zakładka <b>Maszyna → Terminal</b> pokazuje się tylko administratorowi w trybie zaawansowanym. Otwarcie wymaga hasła i kodu 2FA.</li>
			<li>Pisz w polu pod ekranem. Podpowiedzi pokazują się nad nim: <b>Tab</b> wpisuje podświetloną, kolejny Tab przechodzi do następnej, strzałki wybierają, Enter wysyła.</li>
			<li>Sesja kończy się sama po 15 minutach albo po 5 minutach bez pisania. Każda wpisana linia trafia do dziennika zdarzeń; hasła (po „password:”) nie.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Strona „czy serwer działa” dla znajomych</summary>
		<ol>
			<li>W pliku <code>.env</code> dopisz <code>PANEL_PUBLIC_STATUS=1</code> i uruchom panel ponownie.</li>
			<li>Adres <b>/status</b> (np. <code>http://localhost:3000/status</code>) otwiera się bez logowania. Widać na nim, czy serwer działa, od kiedy, jak często działał i Twój komunikat. Nie ma tam adresów ani wersji.</li>
			<li>Komunikat (np. „W sobotę o 22:00 aktualizacja”) wpisujesz na tej samej stronie, gdy jesteś zalogowany jako administrator.</li>
			<li>Inni zobaczą stronę tylko tam, gdzie widzą panel: na VPS albo w sieci domowej. Panel na Twoim komputerze domyślnie słucha tylko na tym komputerze.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Coś nie działa, ale nie wiem co</summary>
		<ol>
			<li>Wejdź w <b>Maszyna → Diagnostyka</b> i kliknij <b>Sprawdź wszystko</b>. Po kilku sekundach zobaczysz listę: na górze to, co jest zepsute, z podpowiedzią, co zrobić.</li>
			<li>Jeśli nie wiesz, jak to naprawić, kliknij <b>Pobierz raport diagnostyczny</b> i wyślij plik koledze albo wklej go Claude’owi. Hasła i klucze są z niego usunięte.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Kontenery Docker</summary>
		<p>Jeśli na maszynie jest Docker, w <b>Maszyna → Usługi</b> widać kontenery: czy działają, ile zużywają, ich log. <b>Nowa wersja</b> pobiera nowy obraz i uruchamia kontener od nowa (tylko dla kontenerów z docker compose). <b>Usuń nieużywane obrazy</b> najpierw pokazuje listę i rozmiary. Dane kontenerów nigdy nie są usuwane.</p>
	</details>
	<details class="card">
		<summary>Sieć i bezpieczeństwo maszyny</summary>
		<ol>
			<li><b>Maszyna → Sieć</b> zaczyna od listy <b>Do poprawy</b>: od najważniejszej rzeczy, prostymi słowami. Nic nie zmienia się samo.</li>
			<li><b>Połączenie</b> pokazuje adres maszyny w sieci, router, DNS i VPN. <b>Sprawdź internet i prędkość</b> mówi, czy maszyna widzi internet i jak szybko pobiera.</li>
			<li><b>Otwarte porty</b> to „drzwi” do programów na maszynie. „Tylko ta maszyna” znaczy, że nikt z zewnątrz się nie połączy.</li>
			<li><b>Logowanie na maszynę (SSH)</b>: możesz wyłączyć logowanie hasłem (panel dalej działa, bo ma swój klucz). Przed ponownym <code>npm run host-setup</code> włącz je na chwilę z powrotem, bo instalacja pyta o hasło.</li>
		</ol>
	</details>
	<details class="card">
		<summary>Osoby i role</summary>
		<p>Każda osoba ma własne konto. Administrator zaprasza ją w <b>Ustawienia → Osoby i role</b>: wybiera rolę, a panel pokazuje jednorazowy kod. Ta osoba klika <b>Dołącz do panelu</b> pod logowaniem i wpisuje kod. <b>Podgląd</b> tylko patrzy, <b>Operator</b> może robić bezpieczne rzeczy (restart i aktualizacja serwera, kopia bazy, łatki bezpieczeństwa), <b>Administrator</b> może wszystko. Przyciski, których twoja rola nie może użyć, są szare z wyjaśnieniem.</p>
	</details>
	<details class="card">
		<summary>Bezpieczeństwo: co panel może, a czego nie</summary>
		<ul>
			<li>Panel łączy się z maszyną kluczem, który pozwala uruchomić tylko agenta panelu. Nie da się nim wpisać dowolnej komendy.</li>
			<li>Rzeczy wymagające uprawnień administratora robi mały pomocnik z zamkniętą listą czynności. Panel nie ma pełnego dostępu do maszyny.</li>
			<li>Każda zmiana ma potwierdzenie z opisem skutków i wpis w dzienniku zdarzeń (Ustawienia).</li>
			<li>Hasło do maszyny wpisujesz tylko raz, w okienku ssh przy instalacji. Panel go nie zna i nie zapisuje.</li>
		</ul>
	</details>
</section>

<section class="section">
	<h2>Najczęstsze pytania</h2>
	{#each FAQ as [qq, a]}<details class="card"><summary>{qq}</summary><p>{a}</p></details>{/each}
</section>

<section class="section">
	<header><h2>Słowniczek</h2><input class="search" bind:value={q} placeholder="Szukaj pojęcia…" aria-label="Szukaj pojęcia" /></header>
	<dl class="gl">
		{#each g as [t, d, e]}<dt>{t}</dt><dd>{d}<br /><span class="mute small">Przykład z LisekMovie: {e}</span></dd>{/each}
	</dl>
</section>

<style>
	.legend, .gl { display: grid; grid-template-columns: minmax(0, 13em) minmax(0, 1fr); gap: 10px 18px; margin: 0; }
	dt { font-weight: 600; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; } dd { margin: 0; color: var(--ink-2); }
	.legend { margin-top: 8px; }
	.ic { color: var(--ink-2); }
	.q { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--gold-soft); color: var(--gold-ink); font-size: 12px; font-weight: 700; }
	h2 { margin-bottom: 6px; }
	details { margin-bottom: 8px; padding: 12px 16px; }
	summary { cursor: pointer; font-weight: 600; }
	.search { max-width: 280px; }
	@media (max-width: 600px) { .legend, .gl { grid-template-columns: 1fr; } dd { margin-bottom: 10px; } }
</style>
