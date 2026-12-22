// One icon library (Lucide), one place: components ask for an icon by its meaning, e.g. <Icon name="warn" />.
import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
import FlaskConicalIcon from '@lucide/svelte/icons/flask-conical';
import TagIcon from '@lucide/svelte/icons/tag';
import ActivityIcon from '@lucide/svelte/icons/activity';
import ServerIcon from '@lucide/svelte/icons/server';
import CpuIcon from '@lucide/svelte/icons/cpu';
import HeartPulseIcon from '@lucide/svelte/icons/heart-pulse';
import CircleQuestionMarkIcon from '@lucide/svelte/icons/circle-question-mark';
import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
import LogOutIcon from '@lucide/svelte/icons/log-out';
import SearchIcon from '@lucide/svelte/icons/search';
import BellIcon from '@lucide/svelte/icons/bell';
import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
import TriangleExclamationPointIcon from '@lucide/svelte/icons/triangle-exclamation-point';
import CircleXIcon from '@lucide/svelte/icons/circle-x';
import ClockIcon from '@lucide/svelte/icons/clock';
import InfoIcon from '@lucide/svelte/icons/info';
import DownloadIcon from '@lucide/svelte/icons/download';
import UploadIcon from '@lucide/svelte/icons/upload';
import FolderIcon from '@lucide/svelte/icons/folder';
import FilmIcon from '@lucide/svelte/icons/film';
import FileIcon from '@lucide/svelte/icons/file';
import CopyIcon from '@lucide/svelte/icons/copy';
import FunnelIcon from '@lucide/svelte/icons/funnel';
import ArrowUpDownIcon from '@lucide/svelte/icons/arrow-up-down';
import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
import MoonIcon from '@lucide/svelte/icons/moon';
import SunIcon from '@lucide/svelte/icons/sun';
import SunMoonIcon from '@lucide/svelte/icons/sun-moon';
import LanguagesIcon from '@lucide/svelte/icons/languages';
import CheckCheckIcon from '@lucide/svelte/icons/check-check';
import MonitorIcon from '@lucide/svelte/icons/monitor';
import SmartphoneIcon from '@lucide/svelte/icons/smartphone';
import MenuIcon from '@lucide/svelte/icons/menu';
import XIcon from '@lucide/svelte/icons/x';
import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
import HardDriveIcon from '@lucide/svelte/icons/hard-drive';
import ThermometerIcon from '@lucide/svelte/icons/thermometer';
import MemoryStickIcon from '@lucide/svelte/icons/memory-stick';
import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
import PowerIcon from '@lucide/svelte/icons/power';
import PlayIcon from '@lucide/svelte/icons/play';
import SquareIcon from '@lucide/svelte/icons/square';
import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
import GitCommitHorizontalIcon from '@lucide/svelte/icons/git-commit-horizontal';
import GitBranchIcon from '@lucide/svelte/icons/git-branch';
import PackageIcon from '@lucide/svelte/icons/package';
import PuzzleIcon from '@lucide/svelte/icons/puzzle';
import AppleIcon from '@lucide/svelte/icons/apple';
import BotIcon from '@lucide/svelte/icons/bot';
import UserIcon from '@lucide/svelte/icons/user';
import LinkIcon from '@lucide/svelte/icons/link';
import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
import WrenchIcon from '@lucide/svelte/icons/wrench';
import TrashIcon from '@lucide/svelte/icons/trash';
import ListIcon from '@lucide/svelte/icons/list';
import EyeIcon from '@lucide/svelte/icons/eye';
import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
import GaugeIcon from '@lucide/svelte/icons/gauge';
import WifiIcon from '@lucide/svelte/icons/wifi';
import BatteryIcon from '@lucide/svelte/icons/battery';
import FanIcon from '@lucide/svelte/icons/fan';
import RocketIcon from '@lucide/svelte/icons/rocket';
import CalendarIcon from '@lucide/svelte/icons/calendar';
import LockIcon from '@lucide/svelte/icons/lock';
import KeyRoundIcon from '@lucide/svelte/icons/key-round';
import MailIcon from '@lucide/svelte/icons/mail';
import LayersIcon from '@lucide/svelte/icons/layers';
import CheckIcon from '@lucide/svelte/icons/check';
import SparklesIcon from '@lucide/svelte/icons/sparkles';
import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
import BanIcon from '@lucide/svelte/icons/ban';
import ZapIcon from '@lucide/svelte/icons/zap';
import NetworkIcon from '@lucide/svelte/icons/network';
import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
import DatabaseIcon from '@lucide/svelte/icons/database';
import Rows3Icon from '@lucide/svelte/icons/rows-3';
import Rows2Icon from '@lucide/svelte/icons/rows-2';
import TerminalIcon from '@lucide/svelte/icons/terminal';
import CircleExclamationPointIcon from '@lucide/svelte/icons/circle-exclamation-point';
import Undo2Icon from '@lucide/svelte/icons/undo-2';
import CircleSlashIcon from '@lucide/svelte/icons/circle-slash';
import SkipForwardIcon from '@lucide/svelte/icons/skip-forward';
import PlusIcon from '@lucide/svelte/icons/plus';
import MinusIcon from '@lucide/svelte/icons/minus';
import ImageIcon from '@lucide/svelte/icons/image';
import MusicIcon from '@lucide/svelte/icons/music';
import FileTextIcon from '@lucide/svelte/icons/file-text';
import MaximizeIcon from '@lucide/svelte/icons/maximize';
import PencilIcon from '@lucide/svelte/icons/pencil';
import TvIcon from '@lucide/svelte/icons/tv';
import Volume2Icon from '@lucide/svelte/icons/volume-2';
import VolumeXIcon from '@lucide/svelte/icons/volume-x';

/** @type {Record<string, any>} */
export const ICONS = {
	dashboard: LayoutDashboardIcon,
	ci: FlaskConicalIcon,
	tag: TagIcon,
	activity: ActivityIcon,
	server: ServerIcon,
	cpu: CpuIcon,
	health: HeartPulseIcon,
	help: CircleQuestionMarkIcon,
	settings: SlidersHorizontalIcon,
	logout: LogOutIcon,
	search: SearchIcon,
	bell: BellIcon,
	refresh: RefreshCwIcon,
	ok: CircleCheckIcon,
	warn: TriangleExclamationPointIcon,
	bad: CircleXIcon,
	clock: ClockIcon,
	info: InfoIcon,
	download: DownloadIcon,
	upload: UploadIcon,
	folder: FolderIcon,
	film: FilmIcon,
	file: FileIcon,
	copy: CopyIcon,
	filter: FunnelIcon,
	sort: ArrowUpDownIcon,
	up: ArrowUpIcon,
	down: ArrowDownIcon,
	moon: MoonIcon,
	sun: SunIcon,
	themeAuto: SunMoonIcon,
	language: LanguagesIcon,
	checkAll: CheckCheckIcon,
	desktop: MonitorIcon,
	phone: SmartphoneIcon,
	menu: MenuIcon,
	x: XIcon,
	chevron: ChevronRightIcon,
	chevronDown: ChevronDownIcon,
	disk: HardDriveIcon,
	temp: ThermometerIcon,
	ram: MemoryStickIcon,
	restart: RotateCcwIcon,
	power: PowerIcon,
	play: PlayIcon,
	stop: SquareIcon,
	spinner: LoaderCircleIcon,
	commit: GitCommitHorizontalIcon,
	branch: GitBranchIcon,
	box: PackageIcon,
	puzzle: PuzzleIcon,
	apple: AppleIcon,
	bot: BotIcon,
	user: UserIcon,
	link: LinkIcon,
	external: ExternalLinkIcon,
	shield: ShieldCheckIcon,
	wrench: WrenchIcon,
	trash: TrashIcon,
	list: ListIcon,
	eye: EyeIcon,
	more: EllipsisIcon,
	gauge: GaugeIcon,
	wifi: WifiIcon,
	battery: BatteryIcon,
	fan: FanIcon,
	rocket: RocketIcon,
	calendar: CalendarIcon,
	lock: LockIcon,
	key: KeyRoundIcon,
	mail: MailIcon,
	layers: LayersIcon,
	check: CheckIcon,
	sparkles: SparklesIcon,
	pause: CirclePauseIcon,
	ban: BanIcon,
	zap: ZapIcon,
	network: NetworkIcon,
	log: ScrollTextIcon,
	database: DatabaseIcon,
	compact: Rows3Icon,
	comfortable: Rows2Icon,
	terminal: TerminalIcon,
	alert: CircleExclamationPointIcon,
	undo: Undo2Icon,
	run: LoaderCircleIcon,
	queued: ClockIcon,
	cancelled: CircleSlashIcon,
	skipped: SkipForwardIcon,
	plus: PlusIcon,
	minus: MinusIcon,
	image: ImageIcon,
	music: MusicIcon,
	text: FileTextIcon,
	fullscreen: MaximizeIcon,
	pencil: PencilIcon,
	tv: TvIcon,
	sound: Volume2Icon,
	muted: VolumeXIcon,
};
