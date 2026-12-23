/**
 * Guide, FAQ and page metadata per language. Shared by howto.js (rendering), site.js (titles and
 * descriptions) and scripts/prerender.mjs (static HTML, JSON-LD and llms-full.txt).
 *
 * sections: [icon, title, blocks]; a block is a paragraph string or a list (array of strings).
 */
export const SITE_URL = 'https://tiledscreensync.harunakajima.com';

export const CONTENT = {
  en: {
    meta: {
      homeTitle: 'TiledScreen Sync – Play one video across multiple phones in sync',
      homeDescription:
        'Free browser app that splits one video across 2–4 smartphones and plays it in sync as a single big screen. No install, no sign-up: create a room, share the invite code, tap play.',
      howtoTitle: 'How to use TiledScreen Sync – multi-phone video wall guide',
      howtoDescription:
        'Step-by-step guide to TiledScreen Sync: create a room, invite phones with a code, choose a quad, stacked or side-by-side layout, and play one video across every screen in sync.',
    },
    title: 'How to use',
    lead: 'Line up several phones and play one video across them as a single big screen, in sync.',
    start: 'Create room',
    sections: [
      ['devices', 'What you need', [['Host: a PC or phone that creates the room and picks the video', 'Clients: 2–4 phones to line up', 'An internet connection on every device (they do not need to share a Wi-Fi network)']]],
      ['add', 'Create a room', ['Tap + on the home screen to create a room with a six-character invite code.']],
      ['share', 'Invite the clients', ['The share button in the dock shows the invite code and link. Clients open the link, or type the code on the home screen and tap →.']],
      ['grid', 'Choose the layout', ['Use the four-square button to pick a shape (quad, stacked, side by side…), then tap the tiles in the centre picture to place each device. Clients can also tap a free tile themselves. Each shape fixes whether phones are held upright or sideways.']],
      ['play_arrow', 'Pick a video and play', ['Choose one of the sample videos (goldfish, fireworks, train window) in settings, or your own video with the upload button. Every device streams it, and when all are ready, ▶ starts them at the same moment and ↻ restarts. If a device cannot load the video it shows a synced Canvas animation instead.']],
      ['fullscreen', 'Show only the picture', ['The fullscreen button, or a double tap on the screen, hides the controls. Match the phone brightness and place them edge to edge for a seamless picture.']],
      ['tune', 'Fine tuning', ['The settings button holds per-device zoom and position correction, plus status such as sync drift (ms).']],
      ['help', 'Troubleshooting', [['Playback does not start: tap the screen to allow playback (browser autoplay rules)', 'A phone shows the animation instead of the video: the connection is slow or the video format is not supported; try a sample video or a smaller MP4', 'Safari on iPhone has no fullscreen button: hide the controls with the eye icon instead']]],
    ],
    faqTitle: 'FAQ',
    faq: [
      ['What is TiledScreen Sync?', 'A free web app that turns several smartphones into one large screen. Each phone shows its own part of the same video, and playback starts and stays in sync across all of them.'],
      ['Do I need to install an app or create an account?', 'No. It runs in the browser (Chrome, Safari, Edge, Firefox) on phones, tablets and PCs. You can also add it to your home screen as a web app.'],
      ['How many phones can I use?', 'Layouts are made for 2 to 4 phones: a 2×2 quad (landscape or portrait), two stacked, or two side by side. The host can be a PC or one of the phones.'],
      ['Do all devices have to be on the same Wi-Fi?', 'No. Devices only need an internet connection. They join the same room with the invite code and each one streams the video.'],
      ['Which videos can I play?', 'Built-in samples (goldfish, fireworks, train window) or your own video file (MP4, WebM or MOV, up to 95 MB). Uploaded videos are kept only temporarily and are deleted automatically after the room closes.'],
      ['How accurate is the sync?', 'Every device measures its clock offset to the server every couple of seconds, starts at a scheduled moment and keeps correcting drift while playing. The settings panel shows the current drift in milliseconds; it is usually a few tens of milliseconds or less.'],
      ['Is it free?', 'Yes. TiledScreen Sync is free to use, with no sign-up or in-app purchases.'],
    ],
  },
  ja: {
    meta: {
      homeTitle: 'TiledScreen Sync – 複数のスマホで1本の動画を同期再生',
      homeDescription:
        '2〜4台のスマホを並べて、1本の動画を大きな1画面として同時再生できる無料のブラウザアプリ。インストール・登録不要。ルームを作って招待コードを共有し、再生ボタンを押すだけ。',
      howtoTitle: 'TiledScreen Sync の使い方 – スマホを並べてマルチ画面で動画再生',
      howtoDescription:
        'TiledScreen Sync の使い方。ルームを作成し、招待コードでスマホを参加させ、田の字・二の字・Ⅱの字の配置を選んで、全画面で1本の動画を同期再生する手順を解説します。',
    },
    title: '使い方',
    lead: '複数のスマホを並べて、1本の動画を大きな1画面として同時に再生します。',
    start: 'ルームを作成',
    sections: [
      ['devices', '用意するもの', [['親機：PC またはスマホ（ルームを作り、動画を選ぶ端末）', '子機：並べたいスマホ 2〜4 台', 'すべての端末がインターネットにつながっていること（同じ Wi-Fi でなくて大丈夫）']]],
      ['add', 'ルームを作る', ['ホームの ＋ を押すと、6文字の招待コード付きのルームができます。']],
      ['share', '子機を招待する', ['ドックの共有ボタンで招待コードとリンクを表示します。子機はリンクを開くか、ホームでコードを入力して → を押します。']],
      ['grid', '配置を決める', ['4マスのボタンで田の字・二の字・Ⅱの字などの形を選び、中央の図のタイルをタップして各端末の位置を決めます。子機は空いているタイルをタップして自分で選ぶこともできます。スマホの縦・横の向きは形ごとに決まっています。']],
      ['play_arrow', '動画を選んで再生', ['設定からサンプル動画（金魚・花火・車窓）を選ぶか、アップロードボタンで手持ちの動画を選びます。各端末がストリーミングで読み込み、全員の準備ができたら ▶ で一斉に再生、↻ で最初から再生します。動画を読み込めない端末は、同期した Canvas アニメーションを代わりに表示します。']],
      ['fullscreen', '映像だけを表示', ['全画面ボタン、または画面のダブルタップで操作 UI を隠します。スマホの明るさをそろえて隙間なく並べると、きれいにつながって見えます。']],
      ['tune', '細かな調整', ['設定ボタンから、端末ごとのズーム・位置の補正や、同期のズレ（ms）などのステータスを確認できます。']],
      ['help', 'うまくいかないとき', [['再生が始まらない：画面をタップして再生を有効にする（ブラウザの自動再生制限）', '動画ではなくアニメーションが出る：通信が遅いか、動画の形式に対応していません。サンプル動画や小さめの MP4 を試してください', 'iPhone の Safari は全画面ボタンに非対応：目のアイコンで UI を隠す']]],
    ],
    faqTitle: 'よくある質問',
    faq: [
      ['TiledScreen Sync とは？', '複数のスマホを1枚の大きな画面として使える無料の Web アプリです。各スマホが同じ動画の担当部分を表示し、再生の開始もその後の進み方も全台でそろえます。'],
      ['アプリのインストールや会員登録は必要？', '不要です。スマホ・タブレット・PC のブラウザ（Chrome、Safari、Edge、Firefox）で動きます。ホーム画面に追加して Web アプリとして使うこともできます。'],
      ['何台まで使える？', '2〜4台向けの配置があります（田の字＝2×2 の横向き・縦向き、二の字＝上下2台、Ⅱの字＝左右2台）。親機は PC でもスマホでもかまいません。'],
      ['全端末が同じ Wi-Fi につながっている必要はある？', 'ありません。インターネットにつながっていれば、招待コードで同じルームに参加し、各端末が動画をストリーミングします。'],
      ['どんな動画を再生できる？', '内蔵のサンプル動画（金魚・花火・車窓）か、手持ちの動画ファイル（MP4・WebM・MOV、95MB まで）です。アップロードした動画は一時的に保存されるだけで、ルームを閉じると自動で削除されます。'],
      ['同期の精度はどれくらい？', '各端末が数秒ごとにサーバーとの時計のズレを測り、予約した時刻に同時に再生を始め、再生中もズレを補正し続けます。設定画面に現在のズレがミリ秒で表示され、通常は数十ミリ秒以内です。'],
      ['料金はかかる？', '無料で使えます。登録や課金もありません。'],
    ],
  },
  es: {
    meta: {
      homeTitle: 'TiledScreen Sync – Reproduce un vídeo en varios móviles sincronizados',
      homeDescription:
        'App web gratuita que divide un vídeo entre 2 y 4 móviles y lo reproduce sincronizado como una gran pantalla. Sin instalar ni registrarse: crea una sala, comparte el código y pulsa reproducir.',
      howtoTitle: 'Cómo usar TiledScreen Sync – guía para videowall con móviles',
      howtoDescription:
        'Guía paso a paso de TiledScreen Sync: crea una sala, invita móviles con un código, elige la disposición en cuadrícula, apilada o lado a lado y reproduce un vídeo en todas las pantallas a la vez.',
    },
    title: 'Cómo usar',
    lead: 'Coloca varios móviles uno junto a otro y reproduce un mismo vídeo como una gran pantalla, en sincronía.',
    start: 'Crear sala',
    sections: [
      ['devices', 'Qué necesitas', [['Anfitrión: un PC o móvil que crea la sala y elige el vídeo', 'Clientes: de 2 a 4 móviles para colocar en fila', 'Conexión a internet en cada dispositivo (no hace falta la misma Wi-Fi)']]],
      ['add', 'Crear una sala', ['Toca + en la pantalla de inicio para crear una sala con un código de invitación de seis caracteres.']],
      ['share', 'Invitar a los clientes', ['El botón de compartir del dock muestra el código y el enlace. Los clientes abren el enlace o escriben el código en el inicio y tocan →.']],
      ['grid', 'Elegir la disposición', ['Con el botón de cuatro cuadros eliges la forma (cuadrícula, apilado, lado a lado…) y tocas las fichas del dibujo central para colocar cada dispositivo. Los clientes también pueden tocar una ficha libre. Cada forma indica si los móviles van en vertical u horizontal.']],
      ['play_arrow', 'Elegir un vídeo y reproducir', ['Elige un vídeo de muestra (peces dorados, fuegos artificiales, vista del tren) en ajustes o tu propio vídeo con el botón de subida. Cada dispositivo lo carga en streaming y, cuando todos están listos, ▶ inicia la reproducción a la vez y ↻ vuelve al principio. Si un dispositivo no puede cargar el vídeo, muestra una animación Canvas sincronizada.']],
      ['fullscreen', 'Mostrar solo la imagen', ['El botón de pantalla completa, o un doble toque, oculta los controles. Iguala el brillo de los móviles y júntalos bien para una imagen continua.']],
      ['tune', 'Ajustes finos', ['En ajustes encontrarás el zoom y la corrección de posición de cada dispositivo, y el estado, como la deriva de sincronía (ms).']],
      ['help', 'Si algo falla', [['No empieza la reproducción: toca la pantalla para permitirla (reglas de reproducción automática)', 'Un móvil muestra la animación en vez del vídeo: la conexión es lenta o el formato no es compatible; prueba un vídeo de muestra o un MP4 más pequeño', 'Safari en iPhone no tiene pantalla completa: oculta los controles con el icono del ojo']]],
    ],
    faqTitle: 'Preguntas frecuentes',
    faq: [
      ['¿Qué es TiledScreen Sync?', 'Una app web gratuita que convierte varios móviles en una sola pantalla grande. Cada móvil muestra su parte del mismo vídeo y la reproducción empieza y se mantiene sincronizada en todos.'],
      ['¿Hay que instalar una app o crear una cuenta?', 'No. Funciona en el navegador (Chrome, Safari, Edge, Firefox) de móviles, tabletas y PC. También puedes añadirla a la pantalla de inicio como app web.'],
      ['¿Cuántos móviles puedo usar?', 'Hay disposiciones para 2 a 4 móviles: cuadrícula 2×2 (horizontal o vertical), dos apilados o dos lado a lado. El anfitrión puede ser un PC o uno de los móviles.'],
      ['¿Todos los dispositivos deben estar en la misma Wi-Fi?', 'No. Solo necesitan conexión a internet. Entran en la misma sala con el código y cada uno carga el vídeo en streaming.'],
      ['¿Qué vídeos puedo reproducir?', 'Las muestras incluidas (peces dorados, fuegos artificiales, vista del tren) o tu propio archivo (MP4, WebM o MOV, hasta 95 MB). Los vídeos subidos se guardan solo temporalmente y se borran al cerrar la sala.'],
      ['¿Qué precisión tiene la sincronía?', 'Cada dispositivo mide cada pocos segundos la diferencia de reloj con el servidor, empieza en un instante programado y corrige la deriva durante la reproducción. El panel de ajustes muestra la deriva en milisegundos; normalmente es de unas decenas de milisegundos o menos.'],
      ['¿Es gratis?', 'Sí, es gratuito, sin registro ni compras.'],
    ],
  },
  zh: {
    meta: {
      homeTitle: 'TiledScreen Sync – 多部手机同步播放同一个视频',
      homeDescription:
        '免费的浏览器应用：把一个视频分配到 2–4 部手机上，作为一块大屏幕同步播放。无需安装、无需注册：创建房间、分享邀请码、点击播放即可。',
      howtoTitle: 'TiledScreen Sync 使用方法 – 用手机拼成视频墙',
      howtoDescription:
        'TiledScreen Sync 使用指南：创建房间、用邀请码让手机加入、选择田字形、上下或左右布局，在所有屏幕上同步播放同一个视频。',
    },
    title: '使用方法',
    lead: '把多部手机并排摆放，将同一个视频作为一块大屏幕同步播放。',
    start: '创建房间',
    sections: [
      ['devices', '准备', [['主机：用来创建房间、选择视频的电脑或手机', '从机：要并排摆放的 2–4 部手机', '所有设备都能连接互联网（无需连接同一个 Wi-Fi）']]],
      ['add', '创建房间', ['在首页点击 +，即可创建带 6 位邀请码的房间。']],
      ['share', '邀请从机', ['点击底部工具栏的分享按钮，显示邀请码和链接。从机打开链接，或在首页输入邀请码后点击 →。']],
      ['grid', '选择布局', ['用四宫格按钮选择形状（田字形、上下、左右等），再点击中央示意图中的格子，为每台设备分配位置。从机也可以自己点击空闲的格子。每种形状都规定了手机竖放还是横放。']],
      ['play_arrow', '选择视频并播放', ['在设置中选择示例视频（金鱼、烟花、车窗），或用上传按钮选择自己的视频。各设备以流式方式加载，全部就绪后按 ▶ 同时播放，按 ↻ 从头播放。无法加载视频的设备会改为显示同步的 Canvas 动画。']],
      ['fullscreen', '只显示画面', ['点击全屏按钮或双击屏幕即可隐藏操作界面。将手机亮度调一致并紧密排列，画面会更连贯。']],
      ['tune', '细节调整', ['在设置中可以调整每台设备的缩放和位置偏差，并查看同步偏移（ms）等状态。']],
      ['help', '遇到问题时', [['无法开始播放：点击屏幕以允许播放（浏览器自动播放限制）', '手机显示动画而不是视频：网络较慢或视频格式不受支持；请试试示例视频或更小的 MP4', 'iPhone 的 Safari 不支持全屏按钮：请用眼睛图标隐藏界面']]],
    ],
    faqTitle: '常见问题',
    faq: [
      ['TiledScreen Sync 是什么？', '一个免费的网页应用，可以把多部手机变成一块大屏幕。每部手机显示同一个视频中属于自己的部分，所有手机同时开始播放并保持同步。'],
      ['需要安装应用或注册账号吗？', '不需要。在手机、平板和电脑的浏览器（Chrome、Safari、Edge、Firefox）中即可使用，也可以添加到主屏幕作为网页应用。'],
      ['最多可以用几部手机？', '提供 2–4 部手机的布局：2×2 田字形（横屏或竖屏）、上下两屏、左右两屏。主机可以是电脑，也可以是其中一部手机。'],
      ['所有设备必须连接同一个 Wi-Fi 吗？', '不需要。只要能上网，用邀请码加入同一个房间，各设备就会流式加载视频。'],
      ['可以播放哪些视频？', '内置示例视频（金鱼、烟花、车窗），或自己的视频文件（MP4、WebM、MOV，最大 95 MB）。上传的视频只临时保存，房间关闭后会自动删除。'],
      ['同步精度如何？', '每台设备每隔几秒测量与服务器的时钟偏差，在预定时刻同时开始播放，并在播放过程中持续校正偏移。设置面板会以毫秒显示当前偏移，通常在几十毫秒以内。'],
      ['收费吗？', '免费使用，无需注册，也没有付费项目。'],
    ],
  },
};

export const LANG_TAGS = { en: 'en', ja: 'ja', es: 'es', zh: 'zh-Hans' };

export function contentFor(lang) {
  return CONTENT[lang] ?? CONTENT.en;
}
