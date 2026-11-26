import { t } from '@sim/core';

export interface PinDescription {
  title: string;
  desc: string;
}

const PWM_UNO = new Set([3, 5, 6, 9, 10, 11]);
const PWM_MEGA = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 44, 45, 46]);

const UNO_SPECIAL: Record<string, string> = {
  '0': t('seri RX (UART alıcı)', 'serial RX (UART receive)'),
  '1': t('seri TX (UART verici)', 'serial TX (UART transmit)'),
  '2': t('INT0 (dış kesme)', 'INT0 (external interrupt)'),
  '3': t('INT1 (dış kesme)', 'INT1 (external interrupt)'),
  '10': 'SPI SS/CS',
  '11': 'SPI MOSI',
  '12': 'SPI MISO',
  '13': t('SPI SCK, dahili LED', 'SPI SCK, built-in LED'),
};

const MEGA_SPECIAL: Record<string, string> = {
  '0': 'Serial RX0',
  '1': 'Serial TX0',
  '2': t('INT4 (dış kesme)', 'INT4 (external interrupt)'),
  '3': t('INT5 (dış kesme)', 'INT5 (external interrupt)'),
  '13': t('dahili LED', 'built-in LED'),
  '14': 'Serial3 TX3',
  '15': 'Serial3 RX3',
  '16': 'Serial2 TX2',
  '17': 'Serial2 RX2',
  '18': 'Serial1 TX1, INT3',
  '19': 'Serial1 RX1, INT2',
  '20': 'I2C SDA, INT1',
  '21': 'I2C SCL, INT0',
  '50': 'SPI MISO',
  '51': 'SPI MOSI',
  '52': 'SPI SCK',
  '53': 'SPI SS/CS',
};

const POWER: [RegExp, string][] = [
  [/^GND|^AGND|^GROUND/i, t('toprak (0 V)', 'ground (0 V)')],
  [/^5V/i, t('besleme çıkışı (5 V)', 'supply output (5 V)')],
  [/^(3\.3V|3V3)(?!_EN)/i, t('besleme çıkışı (3,3 V)', 'supply output (3.3 V)')],
  [/^3V3_EN/i, t('regülatör etkinleştirme', 'regulator enable')],
  [/^(VIN|VSYS)/i, t('besleme girişi', 'supply input')],
  [/^VBUS/i, 'USB 5 V'],
  [/^IOREF/i, t('G/Ç referans gerilimi', 'I/O reference voltage')],
  [/^AREF|^ADC_VREF/i, t('ADC referans gerilimi', 'ADC reference voltage')],
  [/^(RESET|RST|RUN|EN)$/i, t('reset (düşük seviyede kartı sıfırlar)', 'reset (active low)')],
];

function powerDesc(pin: string): string | null {
  for (const [re, desc] of POWER) if (re.test(pin)) return desc;
  return null;
}

function avrPin(type: string, raw: string): PinDescription {
  const pin = raw.replace(/\.\d+$/, '');
  const power = powerDesc(pin);
  if (power) return { title: raw, desc: power };
  const mega = type === 'arduino-mega';
  if (/^A\d+$/.test(pin)) {
    const n = Number(pin.slice(1));
    const parts = [mega ? t('analog giriş (ADC)', 'analog input (ADC)') : n >= 6 ? t('yalnız analog giriş (ADC)', 'analog input only (ADC)') : t('analog giriş (ADC) / dijital', 'analog input (ADC) / digital')];
    if (!mega && pin === 'A4') parts.push('I2C SDA');
    if (!mega && pin === 'A5') parts.push('I2C SCL');
    return { title: raw, desc: parts.join(', ') };
  }
  if (pin === 'SDA') return { title: raw, desc: t('I2C veri (D20 ile aynı)', 'I2C data (same as D20)') };
  if (pin === 'SCL') return { title: raw, desc: t('I2C saat (D21 ile aynı)', 'I2C clock (same as D21)') };
  const n = Number(pin);
  if (Number.isNaN(n)) return { title: raw, desc: t('kart pini', 'board pin') };
  const parts = [t('dijital', 'digital')];
  if ((mega ? PWM_MEGA : PWM_UNO).has(n)) parts.push('PWM~');
  const special = (mega ? MEGA_SPECIAL : UNO_SPECIAL)[pin];
  if (special) parts.push(special);
  return { title: `D${raw}`, desc: parts.join(', ') };
}

function picoPin(pin: string): PinDescription {
  const power = powerDesc(pin);
  if (power) return { title: pin, desc: power };
  const m = /^GP(\d+)$/.exec(pin);
  if (!m) return { title: pin, desc: t('kart pini', 'board pin') };
  const n = Number(m[1]);
  const parts = [t('dijital (GPIO)', 'digital (GPIO)'), 'PWM'];
  if (n >= 26) parts.push(`ADC${n - 26}`);
  if (n === 25) parts.push(t('dahili LED', 'built-in LED'));
  if (n <= 27) parts.push(`I2C${(n >> 1) & 1} ${n % 2 === 0 ? 'SDA' : 'SCL'}`);
  const uart: Record<number, string> = { 0: '0 TX', 1: '0 RX', 4: '1 TX', 5: '1 RX', 8: '1 TX', 9: '1 RX', 12: '0 TX', 13: '0 RX', 16: '0 TX', 17: '0 RX' };
  if (uart[n]) parts.push(`UART${uart[n]}`);
  if (n <= 27) parts.push(`SPI${n >= 8 && n < 16 || n >= 24 ? 1 : 0} ${['MISO', 'CS', 'SCK', 'MOSI'][n % 4]}`);
  return { title: pin, desc: parts.join(', ') };
}

const ESP32_GPIO: Record<number, string> = {
  1: t('UART0 TX (USB seri)', 'UART0 TX (USB serial)'),
  3: t('UART0 RX (USB seri)', 'UART0 RX (USB serial)'),
  2: t('dahili LED, strapping pini', 'built-in LED, strapping pin'),
  5: 'VSPI CS',
  12: t('HSPI MISO, strapping (açılışta HIGH olmamalı)', 'HSPI MISO, strapping (must not be HIGH at boot)'),
  13: 'HSPI MOSI',
  14: 'HSPI SCK',
  15: 'HSPI CS, strapping',
  16: 'UART2 RX',
  17: 'UART2 TX',
  18: 'VSPI SCK',
  19: 'VSPI MISO',
  21: t('I2C SDA (varsayılan)', 'I2C SDA (default)'),
  22: t('I2C SCL (varsayılan)', 'I2C SCL (default)'),
  23: 'VSPI MOSI',
  25: 'DAC1',
  26: 'DAC2',
  32: t('ADC1, dokunmatik', 'ADC1, touch'),
  33: t('ADC1, dokunmatik', 'ADC1, touch'),
  34: t('yalnız giriş, ADC1', 'input only, ADC1'),
  35: t('yalnız giriş, ADC1', 'input only, ADC1'),
  36: t('yalnız giriş, ADC1 (VP)', 'input only, ADC1 (VP)'),
  39: t('yalnız giriş, ADC1 (VN)', 'input only, ADC1 (VN)'),
};

function esp32Pin(pin: string): PinDescription {
  const power = powerDesc(pin);
  if (power) return { title: pin, desc: power };
  const d = /^D(\d+)$/.exec(pin);
  const gpio = d ? Number(d[1]) : pin === 'VP' ? 36 : pin === 'VN' ? 39 : pin === 'RX0' ? 3 : pin === 'TX0' ? 1 : pin === 'RX2' ? 16 : pin === 'TX2' ? 17 : null;
  if (gpio === null) return { title: pin, desc: t('kart pini', 'board pin') };
  const parts = [gpio >= 34 ? t('dijital giriş', 'digital input') : t('dijital (GPIO)', 'digital (GPIO)'), `GPIO${gpio}`];
  if (ESP32_GPIO[gpio]) parts.push(ESP32_GPIO[gpio]);
  return { title: pin, desc: parts.join(', ') };
}

const C3_GPIO: Record<number, string> = {
  0: 'ADC1',
  1: 'ADC1',
  2: 'ADC1, strapping',
  3: 'ADC1',
  4: t('ADC1, SPI SCK (varsayılan)', 'ADC1, SPI SCK (default)'),
  5: t('SPI MISO (varsayılan)', 'SPI MISO (default)'),
  6: t('SPI MOSI (varsayılan)', 'SPI MOSI (default)'),
  7: t('SPI CS (varsayılan)', 'SPI CS (default)'),
  8: t('I2C SDA (varsayılan), strapping', 'I2C SDA (default), strapping'),
  9: t('I2C SCL (varsayılan), BOOT düğmesi', 'I2C SCL (default), BOOT button'),
  18: 'USB D-',
  19: 'USB D+',
  20: 'UART0 RX',
  21: 'UART0 TX',
};

function c3Pin(pin: string): PinDescription {
  const power = powerDesc(pin);
  if (power) return { title: pin, desc: power };
  if (pin === 'TX') return { title: pin, desc: 'UART0 TX (GPIO21)' };
  if (pin === 'RX') return { title: pin, desc: 'UART0 RX (GPIO20)' };
  const m = /^GPIO(\d+)$/.exec(pin);
  if (!m) return { title: pin, desc: t('kart pini', 'board pin') };
  const n = Number(m[1]);
  return { title: pin, desc: [t('dijital (GPIO)', 'digital (GPIO)'), C3_GPIO[n]].filter(Boolean).join(', ') };
}

const MODULE_RULES: [RegExp, string][] = [
  [/^(VCC|VDD|V\+|VIN|VS|\+5V|5V|PWR|VBAT)\d*$/i, t('besleme girişi', 'supply input')],
  [/^(3V3|3\.3V)$/i, t('besleme (3,3 V)', 'supply (3.3 V)')],
  [/^(GND|VSS|V-|GROUND|AGND)[.\d]*$/i, t('toprak', 'ground')],
  [/^(SDA|SDI)$/i, t('I2C veri', 'I2C data')],
  [/^SCL$/i, t('I2C saat', 'I2C clock')],
  [/^(MOSI|DI|SI|SDI)$/i, t('SPI MOSI (ana çıkış)', 'SPI MOSI (master out)')],
  [/^(MISO|DO|SO|SDO)$/i, t('SPI MISO (ana giriş)', 'SPI MISO (master in)')],
  [/^(SCK|SCLK|CLK)$/i, t('saat girişi (SCK/CLK)', 'clock input (SCK/CLK)')],
  [/^(CS|NSS|SS|CSN|CE)$/i, t('çip seçimi (CS, aktif düşük)', 'chip select (CS, active low)')],
  [/^(RST|RESET)$/i, 'reset'],
  [/^(DIO\d|IRQ|INT\d?|IO\d)$/i, t('kesme / dijital G/Ç', 'interrupt / digital I/O')],
  [/^(TXD?|TX\d?)$/i, t('seri veri çıkışı (TX)', 'serial transmit (TX)')],
  [/^(RXD?|RX\d?)$/i, t('seri veri girişi (RX)', 'serial receive (RX)')],
  [/^(DATA|DAT|DQ|DT|DIO|SIG)$/i, t('veri hattı', 'data line')],
  [/^(OUT|OUTPUT|AO|DO)$/i, t('çıkış sinyali', 'output signal')],
  [/^(IN|INPUT|AI)\d?$/i, t('kontrol girişi', 'control input')],
  [/^(TRIG|TRIGGER)$/i, t('tetik girişi', 'trigger input')],
  [/^ECHO$/i, t('yankı çıkışı', 'echo output')],
  [/^(A|ANODE|\+)$/i, t('anot (+)', 'anode (+)')],
  [/^(C|K|CATHODE|-)$/i, t('katot (−)', 'cathode (−)')],
  [/^(NO)$/i, t('normalde açık kontak', 'normally open contact')],
  [/^(NC)$/i, t('normalde kapalı kontak', 'normally closed contact')],
  [/^(COM|C)$/i, t('ortak kontak', 'common contact')],
  [/^(SW|BTN|KEY)$/i, t('anahtar çıkışı', 'switch output')],
  [/^(EN|ENA|ENB|ENABLE)$/i, t('etkinleştirme', 'enable')],
  [/^(PWM)$/i, t('PWM girişi', 'PWM input')],
  [/^(LED|BL)$/i, t('LED / arka ışık', 'LED / backlight')],
  [/^(DC|RS|D\/C)$/i, t('veri/komut seçimi', 'data/command select')],
  [/^(R\d+|C\d+|ROW\d*|COL\d*)$/i, t('tuş matrisi hattı', 'keypad matrix line')],
  [/^(1|2)$/i, t('uç', 'terminal')],
];

function modulePin(pin: string): PinDescription {
  for (const [re, desc] of MODULE_RULES) if (re.test(pin)) return { title: pin, desc };
  return { title: pin, desc: t('modül pini', 'module pin') };
}

/** Pins whose generic name rule would be wrong or too vague for a specific module. */
const PART_RULES: Record<string, [RegExp, string][]> = {
  dht11: [
    [/^SDA$/, t('veri hattı (tek telli)', 'data line (1-wire)')],
    [/^NC$/, t('bağlantısız', 'not connected')],
  ],
  dht22: [
    [/^SDA$/, t('veri hattı (tek telli)', 'data line (1-wire)')],
    [/^NC$/, t('bağlantısız', 'not connected')],
  ],
  battery: [
    [/^\+$/, t('artı (+) kutup', 'positive (+) terminal')],
    [/^-$/, t('eksi (−) kutup', 'negative (−) terminal')],
  ],
  hmc5883l: [[/^DRDY$/, t('veri hazır çıkışı (DRDY)', 'data ready output (DRDY)')]],
  adxl345: [
    [/^SDO$/, t('I2C adres seçimi (GND: 0x53, VCC: 0x1D)', 'I2C address select (GND: 0x53, VCC: 0x1D)')],
    [/^CS$/, t('I2C modu için VCC’ye bağlanır', 'connect to VCC for I2C mode')],
    [/^INT[12]$/, t('kesme çıkışı', 'interrupt output')],
  ],
  itg3200: [
    [/^AD0$/, t('I2C adres seçimi (GND: 0x68, VCC: 0x69)', 'I2C address select (GND: 0x68, VCC: 0x69)')],
    [/^INT$/, t('kesme çıkışı', 'interrupt output')],
    [/^CLKIN$/, t('harici saat girişi', 'external clock input')],
  ],
  tcs34725: [
    [/^LED$/, t('beyaz LED kontrolü (GND’ye çekilirse söner)', 'white LED control (pull to GND to turn off)')],
    [/^INT$/, t('kesme çıkışı (aktif düşük)', 'interrupt output (active low)')],
  ],
  mcp4725: [
    [/^A0$/, t('I2C adres biti (yüksekse adres +1)', 'I2C address bit (HIGH = address +1)')],
    [/^VOUT$/, t('analog çıkış (DAC)', 'analog output (DAC)')],
  ],
  ms5611: [
    [/^CSB$/, t('adres seçimi (VCC: 0x76, GND: 0x77)', 'address select (VCC: 0x76, GND: 0x77)')],
    [/^SDO$/, t('SPI veri çıkışı (I2C’de kullanılmaz)', 'SPI data output (unused in I2C)')],
    [/^PS$/, t('protokol seçimi (VCC: I2C)', 'protocol select (VCC: I2C)')],
  ],
  'tf-luna': [[/^CFG$/, t('yapılandırma girişi', 'configuration input')]],
  'qtr-8rc': [
    [/^LEDON$/, t('IR LED açma/kapama (GND: LED’ler söner)', 'IR LED enable (GND: LEDs off)')],
    [/^[1-8]$/, t('sensör çıkışı (RC zamanlaması)', 'sensor output (RC timing)')],
  ],
  'qtr-8a': [
    [/^LEDON$/, t('IR LED açma/kapama (GND: LED’ler söner)', 'IR LED enable (GND: LEDs off)')],
    [/^[1-8]$/, t('sensör analog çıkışı', 'sensor analog output')],
  ],
  e32: [
    [/^M[01]$/, t('mod seçimi (M0/M1: 00 normal, 11 ayar modu)', 'mode select (M0/M1: 00 normal, 11 config)')],
    [/^AUX$/, t('durum çıkışı (düşük: meşgul)', 'status output (LOW: busy)')],
  ],
  'sbus-receiver': [[/^SBUS$/, t('SBUS seri çıkışı (100000 baud)', 'SBUS serial output (100000 baud)')]],
  'motor-shield': [
    [/^DIR_LATCH$/, t('74HC595 mandal girişi (yön kaydedici)', '74HC595 latch input (direction register)')],
    [/^DIR_CLK$/, t('74HC595 saat girişi', '74HC595 clock input')],
    [/^DIR_SER$/, t('74HC595 seri veri girişi', '74HC595 serial data input')],
    [/^DIR_EN$/, t('çıkış etkinleştirme (aktif düşük)', 'output enable (active low)')],
    [/^PWM(\d)$/, t('motor hız PWM girişi', 'motor speed PWM input')],
    [/^VIN$/, t('harici motor beslemesi (5–12 V)', 'external motor supply (5–12 V)')],
    [/^M(\d)[AB]$/, t('motor çıkışı', 'motor output')],
  ],
};

/** Tooltip text for a pin: boards get a hand-written function table, other parts name-based rules. */
export function describePin(partType: string, pinName: string): PinDescription {
  if (partType === 'arduino-uno' || partType === 'arduino-nano' || partType === 'arduino-mega') return avrPin(partType, pinName);
  if (partType === 'pi-pico') return picoPin(pinName);
  if (partType === 'esp32-devkit') return esp32Pin(pinName);
  if (partType === 'esp32-c3-devkit') return c3Pin(pinName);
  const own = PART_RULES[partType]?.find(([re]) => re.test(pinName));
  if (own) return { title: pinName, desc: own[1] };
  return modulePin(pinName);
}
