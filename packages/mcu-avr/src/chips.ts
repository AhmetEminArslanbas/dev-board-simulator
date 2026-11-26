import {
  ADCMuxInputType,
  ADCReference,
  adcConfig,
  eepromConfig,
  portAConfig,
  portBConfig,
  portCConfig,
  portDConfig,
  portEConfig,
  portFConfig,
  portGConfig,
  portHConfig,
  portJConfig,
  portKConfig,
  portLConfig,
  spiConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  twiConfig,
  usart0Config,
  watchdogConfig,
} from 'avr8js';
import type {
  ADCConfig,
  ADCMuxConfiguration,
  AVRExternalInterrupt,
  AVRPortConfig,
  AVRTimerConfig,
  AVRUSART,
  AVREEPROMConfig,
  SPIConfig,
  TWIConfig,
  WatchdogConfig,
} from 'avr8js';
import type { PortName } from './boards';

type UsartConfig = ConstructorParameters<typeof AVRUSART>[1];

/** Register addresses, interrupt vectors and memory sizes of one AVR microcontroller. */
export interface AvrChip {
  flashBytes: number;
  /** SRAM size without the register file / I/O space (avr8js adds 0x100 itself). */
  sramBytes: number;
  eepromBytes: number;
  ports: [PortName, AVRPortConfig][];
  timers: AVRTimerConfig[];
  usarts: UsartConfig[];
  adc: ADCConfig;
  spi: SPIConfig;
  twi: TWIConfig;
  eeprom: AVREEPROMConfig;
  watchdog: WatchdogConfig;
}

const ATMEGA328P: AvrChip = {
  flashBytes: 0x8000,
  sramBytes: 2048,
  eepromBytes: 1024,
  ports: [
    ['B', portBConfig],
    ['C', portCConfig],
    ['D', portDConfig],
  ],
  timers: [timer0Config, timer1Config, timer2Config],
  usarts: [usart0Config],
  adc: adcConfig,
  spi: spiConfig,
  twi: twiConfig,
  eeprom: eepromConfig,
  watchdog: watchdogConfig,
};

/** ATmega2560 vectors are 2 words apart: the avr8js interrupt address is 2 * (vector number - 1). */
const extInt = (n: number): AVRExternalInterrupt => ({
  EICR: n < 4 ? 0x69 : 0x6a,
  EIMSK: 0x3d,
  EIFR: 0x3c,
  index: n,
  iscOffset: (n % 4) * 2,
  interrupt: 2 + n * 2,
});

const pinChange = (pcie: number, pcmsk: number, vector: number, mask: number, offset: number) => ({
  PCIE: pcie,
  PCICR: 0x68,
  PCIFR: 0x3b,
  PCMSK: pcmsk,
  pinChangeInterrupt: vector,
  mask,
  offset,
});

const plain = (c: AVRPortConfig): AVRPortConfig => ({ PIN: c.PIN, DDR: c.DDR, PORT: c.PORT, externalInterrupts: [] });

const mega2560Channels = (): ADCMuxConfiguration => {
  const channels: ADCMuxConfiguration = {
    0x1e: { type: ADCMuxInputType.Constant, voltage: 1.1 },
    0x1f: { type: ADCMuxInputType.Constant, voltage: 0 },
  };
  for (let ch = 0; ch < 8; ch++) {
    channels[ch] = { type: ADCMuxInputType.SingleEnded, channel: ch };
    channels[0x20 + ch] = { type: ADCMuxInputType.SingleEnded, channel: ch + 8 };
  }
  return channels;
};

const compPins = (
  a: [number, number],
  b: [number, number],
  c?: [number, number],
): Pick<AVRTimerConfig, 'compPortA' | 'compPinA' | 'compPortB' | 'compPinB' | 'compPortC' | 'compPinC'> => ({
  compPortA: a[0],
  compPinA: a[1],
  compPortB: b[0],
  compPinB: b[1],
  compPortC: c?.[0] ?? 0,
  compPinC: c?.[1] ?? 0,
});

const sixteenBitTimer = (
  regs: Pick<AVRTimerConfig, 'TIFR' | 'TIMSK' | 'TCCRA' | 'TCCRB' | 'TCCRC' | 'TCNT' | 'ICR' | 'OCRA' | 'OCRB' | 'OCRC'>,
  vector: number,
  pins: ReturnType<typeof compPins>,
  externalClock: [number, number],
): AVRTimerConfig => ({
  ...timer1Config,
  ...regs,
  ...pins,
  captureInterrupt: vector,
  compAInterrupt: vector + 2,
  compBInterrupt: vector + 4,
  compCInterrupt: vector + 6,
  ovfInterrupt: vector + 8,
  OCFC: 8,
  OCIEC: 8,
  externalClockPort: externalClock[0],
  externalClockPin: externalClock[1],
});

const MEGA_TIMERS: AVRTimerConfig[] = [
  {
    ...timer0Config,
    compAInterrupt: 0x2a,
    compBInterrupt: 0x2c,
    ovfInterrupt: 0x2e,
    ...compPins([portBConfig.PORT, 7], [portGConfig.PORT, 5]),
    externalClockPort: portDConfig.PORT,
    externalClockPin: 7,
  },
  {
    ...timer1Config,
    captureInterrupt: 0x20,
    compAInterrupt: 0x22,
    compBInterrupt: 0x24,
    compCInterrupt: 0x26,
    ovfInterrupt: 0x28,
    OCRC: 0x8c,
    OCFC: 8,
    OCIEC: 8,
    ...compPins([portBConfig.PORT, 5], [portBConfig.PORT, 6], [portBConfig.PORT, 7]),
    externalClockPort: portDConfig.PORT,
    externalClockPin: 6,
  },
  {
    ...timer2Config,
    compAInterrupt: 0x1a,
    compBInterrupt: 0x1c,
    ovfInterrupt: 0x1e,
    ...compPins([portBConfig.PORT, 4], [portHConfig.PORT, 6]),
  },
  sixteenBitTimer(
    { TIFR: 0x38, TIMSK: 0x71, TCCRA: 0x90, TCCRB: 0x91, TCCRC: 0x92, TCNT: 0x94, ICR: 0x96, OCRA: 0x98, OCRB: 0x9a, OCRC: 0x9c },
    0x3e,
    compPins([portEConfig.PORT, 3], [portEConfig.PORT, 4], [portEConfig.PORT, 5]),
    [portEConfig.PORT, 6],
  ),
  sixteenBitTimer(
    { TIFR: 0x39, TIMSK: 0x72, TCCRA: 0xa0, TCCRB: 0xa1, TCCRC: 0xa2, TCNT: 0xa4, ICR: 0xa6, OCRA: 0xa8, OCRB: 0xaa, OCRC: 0xac },
    0x52,
    compPins([portHConfig.PORT, 3], [portHConfig.PORT, 4], [portHConfig.PORT, 5]),
    [portHConfig.PORT, 7],
  ),
  sixteenBitTimer(
    { TIFR: 0x3a, TIMSK: 0x73, TCCRA: 0x120, TCCRB: 0x121, TCCRC: 0x122, TCNT: 0x124, ICR: 0x126, OCRA: 0x128, OCRB: 0x12a, OCRC: 0x12c },
    0x5c,
    compPins([portLConfig.PORT, 3], [portLConfig.PORT, 4], [portLConfig.PORT, 5]),
    [portLConfig.PORT, 2],
  ),
];

const usart = (base: number, rxVector: number): UsartConfig => ({
  rxCompleteInterrupt: rxVector,
  dataRegisterEmptyInterrupt: rxVector + 2,
  txCompleteInterrupt: rxVector + 4,
  UCSRA: base,
  UCSRB: base + 1,
  UCSRC: base + 2,
  UBRRL: base + 4,
  UBRRH: base + 5,
  UDR: base + 6,
});

const ATMEGA2560: AvrChip = {
  flashBytes: 0x40000,
  sramBytes: 8192 + 0x100, // data space has 0x200 bytes of registers/extended I/O, SRAM starts at 0x200
  eepromBytes: 4096,
  ports: [
    ['A', portAConfig],
    ['B', { ...portBConfig, pinChange: pinChange(0, 0x6b, 0x12, 0xff, 0) }],
    ['C', plain(portCConfig)],
    ['D', { ...plain(portDConfig), externalInterrupts: [extInt(0), extInt(1), extInt(2), extInt(3), null, null, null, null] }],
    ['E', { ...portEConfig, externalInterrupts: [null, null, null, null, extInt(4), extInt(5), extInt(6), extInt(7)] }],
    ['F', portFConfig],
    ['G', portGConfig],
    ['H', portHConfig],
    ['J', { ...portJConfig, pinChange: pinChange(1, 0x6c, 0x14, 0x7f, 1) }],
    ['K', { ...portKConfig, pinChange: pinChange(2, 0x6d, 0x16, 0xff, 0) }],
    ['L', portLConfig],
  ],
  timers: MEGA_TIMERS,
  usarts: [usart(0xc0, 0x32), usart(0xc8, 0x48), usart(0xd0, 0x66), usart(0x130, 0x6c)],
  adc: {
    ...adcConfig,
    adcInterrupt: 0x3a,
    numChannels: 16,
    muxInputMask: 0x3f,
    muxChannels: mega2560Channels(),
    adcReferences: [ADCReference.AREF, ADCReference.AVCC, ADCReference.Internal1V1, ADCReference.Internal2V56],
  },
  spi: { ...spiConfig, spiInterrupt: 0x30 },
  twi: { ...twiConfig, twiInterrupt: 0x4e },
  eeprom: { ...eepromConfig, eepromReadyInterrupt: 0x3c },
  watchdog: { ...watchdogConfig, watchdogInterrupt: 0x18 },
};

export const AVR_CHIPS: Record<'atmega328p' | 'atmega2560', AvrChip> = {
  atmega328p: ATMEGA328P,
  atmega2560: ATMEGA2560,
};
