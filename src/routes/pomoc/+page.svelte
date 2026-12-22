<script>
	import { useTr } from '#lib/i18n.js';
	import Status from '#lib/components/Status.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { FAQ, GLOSSARY } from '#lib/glossary.js';
	import { ADVANCED_ADDS } from '#lib/prefs.js';
	import { tick } from 'svelte';
	import { matches } from '#lib/search.js';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import Head from '#lib/components/look/Head.svelte';
	/** @type {{ data: any }} */
	let { data } = $props();
	let q = $state('');
	const tr = useTr();
	const g = $derived(GLOSSARY.filter(([t, d, e]) => !q || matches([t, d, e, tr(t), tr(d)].join(' '), q)));
	// Modern look: one search for topics, questions and the glossary; quick cards open a topic.
	const QUICK = [
		['bad', 'bad', 'Coś jest na czerwono', 'Sprawdź wszystko i napraw przyciskiem', 'p-diagnostyka'],
		['restart', 'run', 'Aktualizacja serwera się nie udała', 'Przyczyna i naprawa krok po kroku', 'p-aktualizacja'],
		['disk', 'warn', 'Dysk prawie pełny', 'Co można bezpiecznie usunąć', 'p-dysk'],
		['user', 'ok', 'Chcę kogoś dodać do panelu', 'Zaproszenie i role', 'p-osoby'],
		['server', 'gold', 'Mam nową maszynę', 'Jak podłączyć do niej panel', 'p-nowa']
	];
	/** @type {HTMLElement|undefined} */
	let box = $state();
	let topics = $state(0);
	const hits = $derived(topics + g.length);
	$effect(() => {
		const need = q.trim();
		let n = 0;
		for (const d of box?.querySelectorAll('details') ?? []) {
			d.hidden = !!need && !matches(`${d.textContent} ${d.dataset.find ?? ''}`, need);
			if (need && !d.hidden) n++;
		}
		topics = n;
	});
	/** @param {string} id */
	async function openTopic(id) {
		await tick();
		const el = document.getElementById(id);
		if (el instanceof HTMLDetailsElement) el.open = true;
		el?.scrollIntoView({ block: 'start' });
		el?.querySelector('summary')?.focus({ preventScroll: true });
	}
	afterNavigate(() => {
		if (page.url.hash.startsWith('#p-')) openTopic(page.url.hash.slice(1));
	});
</script>

<svelte:head><title>{tr("Pomoc · LisekMovie Panel")}</title></svelte:head>

{#snippet colours()}
	<h2>{tr("Co znaczą kolory i znaczki")}</h2>
	<p class="small mute">{tr("Stan zawsze ma ikonę i słowo, nie tylko kolor.")}</p>
	<dl class="legend card">
		<dt><Status s="ok" /></dt><dd>{tr("Wszystko OK, nic nie musisz robić.")}</dd>
		<dt><Status s="warn" text="uwaga" /> <Status s="cancelled" /></dt><dd>{tr("Uwaga, ale to nie błąd w programie (np. GitHub nie dał maszyny). Zwykle wystarczy ponowić.")}</dd>
		<dt><Status s="bad" /></dt><dd>{tr("Coś się zepsuło, trzeba sprawdzić. Przy każdym błędzie jest opis i podpowiedź, co dalej.")}</dd>
		<dt><Status s="run" /></dt><dd>{tr("Właśnie trwa. Panel sam pokaże wynik.")}</dd>
		<dt><Status s="queued" /></dt><dd>{tr("Czeka na wolną maszynę GitHuba.")}</dd>
		<dt><Status s="skipped" /></dt><dd>{tr("Niepotrzebne tym razem, np. pakowanie, gdy nie ma wydania.")}</dd>
		<dt class="ic"><Icon name="bot" size={18} /> / <Icon name="user" size={18} /></dt><dd>{tr("Zmianę w kodzie zrobił Claude / człowiek.")}</dd>
		<dt class="ic"><Icon name="pause" size={18} /></dt><dd>{tr("Akcja przerywa oglądanie (np. restart serwera). Zawsze pyta o potwierdzenie.")}</dd>
		<dt class="ic"><Icon name="lock" size={18} /></dt><dd>{tr("Przycisk jest teraz zablokowany. Pod nim jest powód i co zrobić, żeby go odblokować.")}</dd>
		<dt class="ic"><span class="q">?</span></dt><dd>{tr("Najedź myszką, dotknij albo naciśnij Enter, żeby zobaczyć wyjaśnienie.")}</dd>
	</dl>
{/snippet}

{#snippet modes()}
	<h2>{tr("Tryb Prosty i Zaawansowany")}</h2>
	<p class="small mute">{tr("Przełącznik jest na dole paska bocznego, a na telefonie w menu „Więcej”. Prosty pokazuje werdykty, najważniejsze liczby i podpowiedzi. Zaawansowany pokazuje to samo plus:")}</p>
	<dl class="legend card">{#each ADVANCED_ADDS as [where, what]}<dt>{tr(where)}</dt><dd>{tr(what)}</dd>{/each}</dl>
{/snippet}

{#snippet machine()}
	<h2>{tr("Maszyna serwera: krok po kroku")}</h2>
	<p class="small mute">{tr("Zakładka „Maszyna” pokazuje komputer, na którym działa serwer LisekMovie, i pozwala go obsługiwać bez terminala.")}</p>
	<details class="card" id="p-aktualizacja" open>
		<summary>{tr("Na czerwono: „Ostatnia aktualizacja serwera się nie udała”")}</summary>
		<ol>
			<li>{tr("Kliknij")} <b>{tr("Pokaż przyczynę i napraw")}</b> {tr("przy alercie. Panel przeczyta log aktualizacji i napisze prostymi słowami, co poszło źle.")}</li>
			<li>{tr("Pod opisem jest przycisk naprawy, np.")} <b>{tr("Zwolnij miejsce na dysku")}</b>, <b>{tr("Odłóż lokalne zmiany")}</b> {tr("albo")} <b>{tr("Zaktualizuj oszczędnie")}</b>{tr(". Kliknij go i potwierdź.")}</li>
			<li>{tr("Potem kliknij")} <b>{tr("Zaktualizuj serwer")}</b> {tr("jeszcze raz. Log pokazuje się na żywo pod kafelkami.")}</li>
			<li>{tr("Gdy przyczyna to błąd w kodzie, kliknij")} <b>{tr("Skopiuj dla Claude’a")}</b> {tr("i wklej to Claude’owi. Serwer dalej działa na starej wersji.")}</li>
		</ol>
	</details>
	<details class="card" id="p-dysk" data-find="brak miejsca pełny pamięć space">
		<summary>{tr("Na czerwono: „Dysk prawie pełny”")}</summary>
		<ol>
			<li>{tr("Wejdź w")} <b>{tr("Maszyna → Dysk")}</b> {tr("i kliknij")} <b>{tr("Sprawdź, co zajmuje miejsce")}</b> {tr("(kilka sekund do minuty).")}</li>
			<li>{tr("Na liście „Co można bezpiecznie usunąć” zaznacz pozycje z zielonym znaczkiem")} <b>{tr("bezpieczne")}</b>{tr(". Przy każdej jest rozmiar i opis.")}</li>
			<li>{tr("Kliknij")} <b>{tr("Usuń zaznaczone")}</b>{tr(", przeczytaj podsumowanie i potwierdź. Przy pozycjach systemowych panel poprosi o kod 2FA albo klucz dostępu.")}</li>
			<li>{tr("„Cały folder kompilacji” zwalnia najwięcej, ale następna aktualizacja potrwa wtedy dużo dłużej. Wybierz go, gdy samo bezpieczne sprzątanie nie wystarczy.")}</li>
		</ol>
		<p class="small">{tr("Filmy, seriale, muzyka i inne pliki biblioteki nigdy nie są na tej liście. Panel ich sam nie usuwa.")}</p>
	</details>
	<details class="card">
		<summary>{tr("Na czerwono: „Usługa systemowa z błędem”")}</summary>
		<ol>
			<li>{tr("Wejdź w")} <b>{tr("Maszyna → Usługi")}</b>{tr(". Przy każdej usłudze z błędem jest jej prosta nazwa, opis i fragment logu z przyczyną.")}</li>
			<li><b>{tr("Uruchom ponownie")}</b> {tr("próbuje jeszcze raz.")} <b>{tr("Ukryj błąd")}</b> {tr("czyści czerwony znaczek, gdy usługa nie jest ważna albo problem już minął.")}</li>
			<li><b>{tr("Wyłącz usługę")}</b> {tr("jest dla usług, które ciągle się psują i nie są potrzebne. Wymaga kodu 2FA albo klucza dostępu. Usług potrzebnych do połączenia z maszyną panel nie wyłączy.")}</li>
		</ol>
	</details>
	<details class="card">
		<summary>{tr("Logi serwera i usług")}</summary>
		<p>{tr("Na dole strony „Maszyna” są zakładki z logiem serwera i logiem aktualizacji. Przewijają się na żywo. Możesz szukać słowa, pokazać tylko błędy albo pobrać log jako plik.")}</p>
	</details>
	<details class="card">
		<summary>{tr("Kopia bazy danych i przywracanie")}</summary>
		<ol>
			<li>{tr("Wejdź w")} <b>{tr("Maszyna → Serwer")}</b>{tr(". W „Kopie bazy danych” widać, kiedy była ostatnia kopia. Aktualizacja serwera sama robi kopię przed każdą zmianą.")}</li>
			<li><b>{tr("Zrób kopię teraz")}</b> {tr("zapisuje całą bazę (konta, biblioteki, postęp oglądania) w jednym pliku na maszynie. Serwer działa dalej.")}</li>
			<li><b>{tr("Przywróć")}</b> {tr("cofa bazę do stanu z tej kopii. Wymaga kodu 2FA albo klucza dostępu. Najpierw panel robi kopię obecnej bazy, więc da się to cofnąć. Na minutę lub dwie serwer jest wyłączony.")}</li>
			<li>{tr("Jeśli przywracanie się nie uda, baza zostaje dokładnie taka, jak przed nim.")}</li>
		</ol>
	</details>
	<details class="card">
		<summary>{tr("Ustawienia serwera")}</summary>
		<p>{tr("W")} <b>{tr("Maszyna → Serwer → Ustawienia serwera")}</b> {tr("zmienisz m.in. szczegółowość logów i strefę czasową. Kliknij")} <b>{tr("Pokaż, co się zmieni")}</b>{tr(", sprawdź listę zmian i zapisz. Serwer uruchomi się ponownie.")} <b>{tr("Cofnij ostatnią zmianę")}</b> {tr("przywraca poprzednie ustawienia. Hasła i klucze serwera nigdy nie trafiają do panelu.")}</p>
	</details>
	<details class="card">
		<summary>{tr("Aktualizacje systemu i restart maszyny")}</summary>
		<ol>
			<li>{tr("W")} <b>{tr("Maszyna → System")}</b> {tr("widać aktualizacje programów systemowych. Te oznaczone „bezpieczeństwo” instaluj szybko:")} <b>{tr("Zainstaluj aktualizacje bezpieczeństwa")}</b>.</li>
			<li>{tr("Gdy panel napisze, że po aktualizacjach trzeba uruchomić maszynę ponownie, użyj")} <b>{tr("Zaplanuj o godzinie…")}</b> {tr("i wybierz noc, np. 04:00. Do tego czasu możesz to anulować.")}</li>
			<li><b>{tr("Wyłącz maszynę")}</b> {tr("wyłącza komputer na dobre: włączyć go można tylko przyciskiem na komputerze (albo przez Wake-on-LAN, jeśli jest włączony).")}</li>
			<li>{tr("Niżej, w")} <b>{tr("Ustawienia zasilania")}</b>{tr(", są bateria i zasilacz oraz, jeśli maszyna to laptop, co ma się dziać po zamknięciu klapy. Dla serwera wybierz")} <b>{tr("Nic nie rób")}</b>{tr(". Komputer stacjonarny nie ma tych pól.")}</li>
		</ol>
	</details>
	<details class="card" id="p-nowa" data-find="nowy komputer przeprowadzka zmiana serwera login hasło kolega adres new machine move">
		<summary>{tr("Nowa maszyna: podłączenie krok po kroku")}</summary>
		<ol>
			<li>{tr("Kolega instaluje na nowej maszynie Linuksa, serwer LisekMovie i zdalne logowanie (ssh). Podaje ci trzy rzeczy: adres maszyny, login i hasło. Login musi mieć prawo do sudo.")}</li>
			<li>{tr("Jeśli maszyna jest w innej sieci, włącz na swoim komputerze WireGuard. Potem w folderze panelu kliknij dwa razy plik")} <b>podlacz-serwer</b> {tr("(na Linuksie wpisz: npm run connect).")}</li>
			<li>{tr("Wpisz adres i login, a potem dwa razy hasło: raz do połączenia, raz do instalacji. Podczas pisania hasła nic nie widać. Panel go nie widzi i nie zapisuje.")}</li>
			<li>{tr("Program sam zainstaluje na maszynie to, czego panel potrzebuje, zapisze ustawienia i uruchomi panel ponownie. Na końcu napisze „DZIAŁA” albo „BRAKUJE” i co z tym zrobić.")}</li>
			<li>{tr("Coś poprawiłeś albo kolega dopiero teraz zainstalował serwer? Uruchom program jeszcze raz, niczego nie zepsuje. Pełne sprawdzenie:")} <b>{tr("Maszyna → Diagnostyka")}</b> {tr("i kliknij")} <b>{tr("Sprawdź wszystko")}</b>. {tr("Zielona lista znaczy, że wszystko działa.")}</li>
			<li>{tr("Statystyki oglądania potrzebują klucza z nowego serwera: osoba prowadząca serwer robi go w panelu admina LisekMovie (zakładka API, uprawnienie stats). Program o niego zapyta, można go pominąć i podać później.")}</li>
		</ol>
	</details>
	<details class="card">
		<summary>{tr("Kopia całej maszyny (na wypadek awarii albo przeprowadzki)")}</summary>
		<ol>
			<li>{tr("Podłącz dysk USB do maszyny. W")} <b>{tr("Maszyna → System → Kopia ustawień maszyny")}</b> {tr("kliknij")} <b>{tr("Zrób kopię teraz")}</b> {tr("i wybierz ten dysk.")}</li>
			<li>{tr("Kliknij")} <b>{tr("Sprawdź, czy kompletna")}</b>{tr(": panel rozpakuje kopię na próbę i sprawdzi każdy plik.")}</li>
			<li>{tr("W kopii są ustawienia serwera, baza danych i ustawienia systemu. Są w niej też hasła serwera, dlatego nie da się jej pobrać przez przeglądarkę. Trzymaj dysk w bezpiecznym miejscu.")}</li>
			<li>{tr("W")} <b>{tr("Harmonogramie")}</b> {tr("możesz ustawić, żeby kopia robiła się sama, np. w każdą niedzielę.")}</li>
		</ol>
	</details>
	<details class="card">
		<summary>{tr("Zadania o stałej porze i strażnik serwera")}</summary>
		<ol>
			<li>{tr("W")} <b>{tr("Maszyna → Harmonogram")}</b> {tr("przy zadaniu (np.")} <b>{tr("Kopia bazy danych")}</b>{tr(") kliknij")} <b>{tr("Włącz")}</b>{tr(", zaznacz dni (żaden = codziennie) i godzinę, np. 04:00. Maszyna zrobi to sama, nawet gdy panel jest wyłączony.")}</li>
			<li>{tr("Ponowne uruchomienie i aktualizacja serwera czekają, aż nikt nie ogląda (najdłużej 2 godziny). Jeśli ktoś ogląda dłużej, zadanie jest pomijane do następnego razu.")}</li>
			<li><b>{tr("Strażnik serwera")}</b> {tr("uruchamia serwer ponownie, gdy ten padnie. Jeśli serwer pada raz za razem, strażnik przestaje próbować, a panel wysyła alarm.")}</li>
		</ol>
	</details>
	<details class="card">
		<summary>{tr("Pliki na maszynie: wgrywanie, porządki i kosz")}</summary>
		<ol>
			<li><b>{tr("Maszyna → Pliki")}</b> {tr("pokazuje tylko dozwolone foldery: foldery bibliotek z ustawień serwera, folder")} <b>{tr("Wgrane pliki")}</b> {tr("i kopie bazy. Nigdzie indziej panel nie zajrzy.")}</li>
			<li>{tr("Żeby dodać film: przeciągnij go na stronę albo kliknij")} <b>{tr("Wybierz filmy")}</b>{tr(". Panel zaproponuje bibliotekę i nazwę, a po potwierdzeniu wyśle plik na maszynę. Największy plik to 50 GB.")}</li>
			<li>{tr("W trakcie możesz chodzić po panelu, wstrzymać wgrywanie i je wznowić. Po zerwaniu połączenia panel dokończy plik od miejsca przerwania. Prędkość zależy od sieci domowej, a gdy maszyna jest gdzie indziej, od wysyłania w Twoim internecie.")}</li>
			<li>{tr("Kliknij folder, żeby do niego wejść, a plik, żeby go otworzyć: obrazki, filmy, muzykę, napisy i teksty. Filmy, których przeglądarka nie zna, maszyna przerabia na żywo, więc to tylko podgląd.")}</li>
			<li>{tr("Podgląd trzeba raz włączyć. W folderze panelu uruchom po kolei:")} <code>npm run host-setup</code>, <code>npm run host-setup -- --root</code>.</li>
			<li><b>{tr("Do kosza")}</b> {tr("niczego nie kasuje: plik trafia do ukrytego kosza w tym samym folderze i serwer przestaje go widzieć. W sekcji")} <b>{tr("Kosz")}</b> {tr("kliknij")} <b>{tr("Przywróć")}</b>{tr(", a wróci na stare miejsce. Pliki z biblioteki wyrzuca tylko administrator, z zaznaczonym potwierdzeniem i kodem 2FA.")}</li>
			<li><b>{tr("Usuń na zawsze")}</b> {tr("to jedyne prawdziwe usuwanie. Panel nigdy nie opróżnia kosza sam.")}</li>
			<li>{tr("Jeśli serwer nie widzi wgranego filmu, kliknij")} <b>{tr("Sprawdź uprawnienia")}</b>{tr(". Gdy „Serwer może tu czytać” to „nie”, kliknij")} <b>{tr("Napraw uprawnienia")}</b>.</li>
		</ol>
	</details>
	<details class="card">
		<summary>{tr("Terminal krok po kroku")}</summary>
		<ol>
			<li>{tr("Terminal jest domyślnie wyłączony. Włącza go administrator: na komputerze z panelem")} <code>{tr("npm run host-setup -- --terminal")}</code>{tr(", potem")} <code>{tr("PANEL_TERMINAL=1")}</code> {tr("w pliku")} <code>{tr(".env")}</code> {tr("i ponowne uruchomienie panelu.")}</li>
			<li>{tr("Zakładka")} <b>{tr("Maszyna → Terminal")}</b> {tr("pokazuje się tylko administratorowi w trybie zaawansowanym. Otwarcie wymaga hasła oraz kodu 2FA albo klucza dostępu.")}</li>
			<li>{tr("Nie znasz poleceń? Kliknij zadanie na liście „Co chcesz zrobić?” obok ekranu. Rzeczy z napisem „tylko sprawdza” niczego nie zepsują. Panel mówi, na co patrzeć, i tłumaczy błędy.")}</li>
			<li>{tr("Pisz w polu pod ekranem. Podpowiedzi pokazują się nad nim:")} <b>{tr("Tab")}</b> {tr("wpisuje podświetloną, kolejny Tab przechodzi do następnej, strzałki wybierają, Enter wysyła.")}</li>
			<li>{tr("Sesja kończy się sama po 15 minutach albo po 5 minutach bez pisania. Każda wpisana linia trafia do dziennika zdarzeń; hasła (po „password:”) nie.")}</li>
		</ol>
	</details>
	<details class="card">
		<summary>{tr("Strona „czy serwer działa” dla znajomych")}</summary>
		<ol>
			<li>{tr("W pliku")} <code>{tr(".env")}</code> {tr("dopisz")} <code>{tr("PANEL_PUBLIC_STATUS=1")}</code> {tr("i uruchom panel ponownie.")}</li>
			<li>{tr("Adres")} <b>{tr("/status")}</b> {tr("(np.")} <code>{tr("http://localhost:3000/status")}</code>{tr(") otwiera się bez logowania. Widać na nim, czy serwer działa, od kiedy, jak często działał i Twój komunikat. Nie ma tam adresów ani wersji.")}</li>
			<li>{tr("Komunikat (np. „W sobotę o 22:00 aktualizacja”) wpisujesz na tej samej stronie, gdy jesteś zalogowany jako administrator.")}</li>
			<li>{tr("Inni zobaczą stronę tylko tam, gdzie widzą panel: na VPS albo w sieci domowej. Panel na Twoim komputerze domyślnie słucha tylko na tym komputerze.")}</li>
		</ol>
	</details>
	<details class="card" id="p-diagnostyka" data-find="awaria błąd czerwone naprawa broken repair">
		<summary>{tr("Coś nie działa, ale nie wiem co")}</summary>
		<ol>
			<li>{tr("Wejdź w")} <b>{tr("Maszyna → Diagnostyka")}</b> {tr("i kliknij")} <b>{tr("Sprawdź wszystko")}</b>{tr(". Po kilku sekundach zobaczysz listę: na górze to, co jest zepsute, z podpowiedzią, co zrobić.")}</li>
			<li>{tr("Przy problemie, który panel umie naprawić, jest przycisk, np.")} <b>{tr("Uruchom serwer")}</b>{tr(". Najpierw zobaczysz, co panel zrobi i czy ktoś teraz ogląda. Potem panel sam sprawdzi, czy pomogło.")}</li>
			<li>{tr("Niżej jest")} <b>{tr("Historia awarii")}</b>{tr(": co się psuło, jak długo to trwało i co pomogło.")}</li>
			<li>{tr("Jeśli nie wiesz, jak to naprawić, kliknij")} <b>{tr("Pobierz raport diagnostyczny")}</b> {tr("i wyślij plik koledze albo wklej go Claude’owi. Hasła i klucze są z niego usunięte.")}</li>
		</ol>
	</details>
	<details class="card">
		<summary>{tr("Kontenery Docker")}</summary>
		<p>{tr("Jeśli na maszynie jest Docker, w")} <b>{tr("Maszyna → Usługi")}</b> {tr("widać kontenery: czy działają, ile zużywają, ich log.")} <b>{tr("Nowa wersja")}</b> {tr("pobiera nowy obraz i uruchamia kontener od nowa (tylko dla kontenerów z docker compose).")} <b>{tr("Usuń nieużywane obrazy")}</b> {tr("najpierw pokazuje listę i rozmiary. Dane kontenerów nigdy nie są usuwane.")}</p>
	</details>
	<details class="card">
		<summary>{tr("Sieć i bezpieczeństwo maszyny")}</summary>
		<ol>
			<li><b>{tr("Maszyna → Sieć")}</b> {tr("zaczyna od listy")} <b>{tr("Do poprawy")}</b>{tr(": od najważniejszej rzeczy, prostymi słowami. Nic nie zmienia się samo.")}</li>
			<li><b>{tr("Połączenie")}</b> {tr("pokazuje adres maszyny w sieci, router, DNS i VPN.")} <b>{tr("Sprawdź internet i prędkość")}</b> {tr("mówi, czy maszyna widzi internet i jak szybko pobiera.")}</li>
			<li><b>{tr("Otwarte porty")}</b> {tr("to „drzwi” do programów na maszynie. „Tylko ta maszyna” znaczy, że nikt z zewnątrz się nie połączy.")}</li>
			<li><b>{tr("Logowanie na maszynę (SSH)")}</b>{tr(": możesz wyłączyć logowanie hasłem (panel dalej działa, bo ma swój klucz). Przed ponownym")} <code>{tr("npm run host-setup")}</code> {tr("włącz je na chwilę z powrotem, bo instalacja pyta o hasło.")}</li>
		</ol>
	</details>
	<details class="card" id="p-osoby" data-find="zaproszenie zaprosić dodać kogoś konto kolega invite add someone">
		<summary>{tr("Osoby i role")}</summary>
		<p>{tr("Każda osoba ma własne konto. Administrator zaprasza ją w")} <b>{tr("Ustawienia → Osoby i role")}</b>{tr(": wybiera rolę, a panel pokazuje jednorazowy kod. Ta osoba klika")} <b>{tr("Dołącz do panelu")}</b> {tr("pod logowaniem i wpisuje kod.")} <b>{tr("Podgląd")}</b> {tr("tylko patrzy,")} <b>{tr("Operator")}</b> {tr("może robić bezpieczne rzeczy (restart i aktualizacja serwera, kopia bazy, łatki bezpieczeństwa),")} <b>{tr("Administrator")}</b> {tr("może wszystko. Przyciski, których twoja rola nie może użyć, są szare z wyjaśnieniem.")}</p>
	</details>
	<details class="card">
		<summary>{tr("Bezpieczeństwo: co panel może, a czego nie")}</summary>
		<ul>
			<li>{tr("Panel łączy się z maszyną kluczem, który pozwala uruchomić tylko agenta panelu. Nie da się nim wpisać dowolnej komendy.")}</li>
			<li>{tr("Rzeczy wymagające uprawnień administratora robi mały pomocnik z zamkniętą listą czynności. Panel nie ma pełnego dostępu do maszyny.")}</li>
			<li>{tr("Każda zmiana ma potwierdzenie z opisem skutków i wpis w dzienniku zdarzeń (Ustawienia).")}</li>
			<li>{tr("Hasło do maszyny wpisujesz tylko raz, w okienku ssh przy instalacji. Panel go nie zna i nie zapisuje.")}</li>
		</ul>
	</details>
{/snippet}

{#snippet faq()}
	<h2>{tr("Najczęstsze pytania")}</h2>
	{#each FAQ as [qq, a]}<details class="card"><summary>{tr(qq)}</summary><p>{tr(a)}</p></details>{/each}
{/snippet}

{#snippet gloss()}
	<header><h2>{tr("Słowniczek")}</h2>{#if data.look === 'classic'}<input class="search" bind:value={q} placeholder={tr("Szukaj pojęcia…")} aria-label={tr("Szukaj pojęcia")} />{/if}</header>
	<dl class="gl">
		{#each g as [t, d, e]}<dt>{tr(t)}</dt><dd>{tr(d)}<br /><span class="mute small">{tr("Przykład z LisekMovie:")} {tr(e)}</span></dd>{/each}
	</dl>
{/snippet}

{#if data.look === 'classic'}
	<section class="section">
		<h1>{tr("Pomoc")}</h1>
		<p class="lede">{tr("Wszystko, co trzeba wiedzieć, żeby korzystać z panelu, bez znajomości programowania.")}</p>
	</section>

	<section class="section">
		{@render colours()}
	</section>

	<section class="section" id="tryby">
		{@render modes()}
	</section>

	<section class="section" id="maszyna">
		{@render machine()}
	</section>

	<section class="section">
		{@render faq()}
	</section>

	<section class="section">
		{@render gloss()}
	</section>
{:else}
	<div class="lk" bind:this={box}>
		<Head title="Pomoc" text="Wszystko, co trzeba wiedzieć, bez znajomości programowania." />
		<div class="card find">
			<label for="find">{tr("W czym pomóc?")}</label>
			<div class="in"><Icon name="search" size={20} /><input id="find" type="search" bind:value={q} placeholder={tr("np. dysk, zaproszenie, kopia bazy")} /></div>
			{#if q.trim()}<p class="small mute" role="status">{tr(hits ? `Znalezione tematy: ${hits}` : 'Nic nie znaleziono. Spróbuj krótszego słowa.')}</p>{/if}
		</div>
		{#if !q.trim()}
			<div class="lk-h"><h2>{tr("Najczęstsze sprawy")}</h2></div>
			<div class="quick">
				{#each QUICK as [icon, level, title, text, id]}
					<a class="card lk-card lvl-{level}" href="#{id}" onclick={(e) => { e.preventDefault(); openTopic(id); }}><span class="lk-tile"><Icon name={icon} size={18} /></span><b>{tr(title)}</b><span class="small mute">{tr(text)}</span></a>
				{/each}
			</div>
		{/if}
		<div class="lk-split" class:one={!!q.trim()}>
			<section id="maszyna">{@render machine()}</section>
			{#if !q.trim()}<div class="side"><section>{@render colours()}</section><section id="tryby">{@render modes()}</section></div>{/if}
		</div>
		<section>{@render faq()}</section>
		<section>{@render gloss()}</section>
	</div>
{/if}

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
	.find label { margin: 0 0 8px; font-size: var(--t-md); }
	.in { position: relative; }
	.in > :global(svg) { position: absolute; left: 16px; top: 50%; translate: 0 -50%; color: var(--gold-ink); pointer-events: none; }
	.in input { min-height: 52px; padding-left: 48px; border-radius: var(--radius); }
	.quick { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); }
	.quick a { color: var(--ink); text-decoration: none; gap: 6px; }
	.quick a:hover { border-color: var(--gold-dim); }
	.quick .lk-tile { margin-bottom: 6px; }
	.lk h2 { font-size: var(--t-lg); font-weight: 600; }
	.lk details { scroll-margin-top: 84px; }
	.side { display: grid; gap: 22px; align-content: start; }
	.side .legend { grid-template-columns: 1fr; gap: 4px; padding: 16px; }
	.side .legend dd { margin-bottom: 10px; font-size: var(--t-sm); }
	.one { grid-template-columns: minmax(0, 1fr); }
</style>
