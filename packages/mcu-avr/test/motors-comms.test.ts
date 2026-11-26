import { describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_MEGA, ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import {
  A4988,
  DcMotor,
  Esp01,
  L298n,
  Mfrc522,
  Neo6m,
  RfidCard,
  SdCardModule,
  Stepper28byj,
  crcA,
} from '@sim/parts';
import { compileOrThrow } from './helpers';

const MEGA = 'arduino:avr:mega';

function addBoard(sim: Simulation, hex: string, spec = ARDUINO_UNO, id = 'uno') {
  const board = sim.addPart(new AvrBoard(id, spec));
  let text = '';
  board.onSerial((b) => (text += String.fromCharCode(b)));
  board.loadProgram(hex);
  return { board, serial: () => text };
}

const warnings = (sim: Simulation): string[] => sim.circuit.getDiagnostics().map((d) => d.key);

function wireUln2003(sim: Simulation): void {
  for (let i = 1; i <= 4; i++) sim.connect(`uno.${7 + i}`, `stepper.IN${i}`);
  sim.connect('uno.5V', 'stepper.+');
  sim.connect('uno.GND.1', 'stepper.-');
}

describe('28BYJ-48 + ULN2003', () => {
  it('Stepper.h step(2048) at 15 RPM turns the shaft one revolution', async () => {
    const hex = await compileOrThrow(`
      #include <Stepper.h>
      Stepper s(2048, 8, 10, 9, 11);
      void setup() { Serial.begin(9600); s.setSpeed(15); s.step(2048); Serial.println("done"); }
      void loop() {}`);
    const sim = new Simulation();
    const uno = addBoard(sim, hex);
    const motor = sim.addPart(new Stepper28byj('stepper'));
    wireUln2003(sim);
    sim.circuit.build();
    sim.runFor(ms(4400));
    expect(uno.serial()).toContain('done');
    const angle = motor.getState().angle as number;
    expect(angle).toBeGreaterThan(358);
    expect(angle).toBeLessThan(362);
    expect(motor.getState().missedSteps).toBe(0);
  });

  it('AccelStepper HALF4WIRE needs 4096 half steps per revolution and runs in both directions', async () => {
    const hex = await compileOrThrow(`
      #include <AccelStepper.h>
      AccelStepper s(AccelStepper::HALF4WIRE, 8, 10, 9, 11);
      void setup() { s.setMaxSpeed(800); s.setSpeed(-800); }
      void loop() { if (s.currentPosition() > -1024) s.runSpeed(); }`);
    const sim = new Simulation();
    addBoard(sim, hex);
    const motor = sim.addPart(new Stepper28byj('stepper'));
    wireUln2003(sim);
    sim.circuit.build();
    sim.runFor(ms(1500));
    const angle = motor.getState().angle as number;
    expect(angle).toBeLessThan(-88.5);
    expect(angle).toBeGreaterThan(-91.5);
    expect(motor.getState().missedSteps).toBe(0);
  });

  it('skips steps and warns when driven faster than ~15 RPM', async () => {
    const hex = await compileOrThrow(`
      const byte seq[4] = {0b0011, 0b0110, 0b1100, 0b1001};
      void setup() { DDRB |= 0x0F; }
      void loop() { static byte i = 0; PORTB = seq[i++ & 3]; delay(1); }`);
    const sim = new Simulation();
    addBoard(sim, hex);
    const motor = sim.addPart(new Stepper28byj('stepper'));
    wireUln2003(sim);
    sim.circuit.build();
    sim.runFor(ms(300));
    expect(motor.getState().missedSteps as number).toBeGreaterThan(100);
    expect(Math.abs(motor.getState().angle as number)).toBeLessThan(10);
    expect(warnings(sim)).toContain('stepper:skipped');
  });
});

describe('A4988 + NEMA17', () => {
  const sketch = `
    #include <AccelStepper.h>
    AccelStepper s(AccelStepper::DRIVER, 3, 4);
    void setup() { s.setMaxSpeed(1000); s.setAcceleration(4000); s.moveTo(400); }
    void loop() { s.run(); }`;

  function wireDriver(sim: Simulation, hex: string, microstep: boolean, linkReset = true) {
    addBoard(sim, hex);
    const drv = sim.addPart(new A4988('drv'));
    sim.connect('uno.3', 'drv.STEP');
    sim.connect('uno.4', 'drv.DIR');
    sim.connect('uno.5V', 'drv.VDD');
    sim.connect('uno.5V', 'drv.VMOT');
    sim.connect('uno.GND.1', 'drv.GND.1');
    sim.connect('uno.GND.2', 'drv.GND.2');
    if (linkReset) sim.connect('drv.RESET', 'drv.SLEEP');
    if (microstep) for (const pin of ['MS1', 'MS2', 'MS3']) sim.connect('uno.5V', `drv.${pin}`);
    sim.circuit.build();
    return drv;
  }

  it('400 full steps with AccelStepper DRIVER mode are 2 revolutions', async () => {
    const sim = new Simulation();
    const drv = wireDriver(sim, await compileOrThrow(sketch), false);
    sim.runFor(ms(1500));
    expect(drv.getState().angle).toBeCloseTo(720, 0);
    expect(drv.getState().stepsPerRev).toBe(200);
    expect(warnings(sim)).not.toContain('drv:short-pulse');
  });

  it('MS1-MS3 high selects 1/16 microstepping (3200 steps per revolution)', async () => {
    const sim = new Simulation();
    const drv = wireDriver(sim, await compileOrThrow(sketch), true);
    sim.runFor(ms(1500));
    expect(drv.getState().stepsPerRev).toBe(3200);
    expect(drv.getState().angle).toBeCloseTo(45, 0);
  });

  it('does not move and warns when RESET is left floating', async () => {
    const sim = new Simulation();
    const drv = wireDriver(sim, await compileOrThrow(sketch), false, false);
    sim.runFor(ms(600));
    expect(drv.getState().angle).toBe(0);
    expect(warnings(sim)).toContain('drv:reset-floating');
  });
});

describe('L298N + DC motor', () => {
  const sketch = (in1: number, in2: number) => `
    void setup() { pinMode(7, OUTPUT); pinMode(8, OUTPUT); digitalWrite(7, ${in1}); digitalWrite(8, ${in2}); analogWrite(5, 128); }
    void loop() {}`;

  async function run(in1: number, in2: number) {
    const sim = new Simulation();
    addBoard(sim, await compileOrThrow(sketch(in1, in2)));
    const driver = sim.addPart(new L298n('l298n', false, true));
    const motor = sim.addPart(new DcMotor('motor'));
    sim.connect('uno.7', 'l298n.IN1');
    sim.connect('uno.8', 'l298n.IN2');
    sim.connect('uno.5', 'l298n.ENA');
    sim.connect('uno.5V', 'l298n.12V');
    sim.connect('uno.5V', 'l298n.5V');
    sim.connect('uno.GND.1', 'l298n.GND');
    sim.connect('l298n.OUT1', 'motor.M+');
    sim.connect('l298n.OUT2', 'motor.M-');
    sim.circuit.build();
    sim.runFor(ms(1500));
    return { sim, driver, motor };
  }

  it('analogWrite(ENA, 128) gives about half of the (5 V - 2 V) drive and turns clockwise', async () => {
    const { motor } = await run(1, 0);
    const state = motor.getState();
    // ~3 V drive at 50 % duty, sagging over the 8 ohm armature -> ~1.2-1.5 V average -> 40-50 RPM (33.3 RPM/V)
    expect(state.rpm as number).toBeGreaterThan(30);
    expect(state.rpm as number).toBeLessThan(60);
    expect(state.direction).toBe('cw');
  });

  it('swapping IN1/IN2 reverses the motor and equal inputs brake it', async () => {
    const reverse = await run(0, 1);
    expect(reverse.motor.getState().rpm as number).toBeLessThan(-30);
    expect(reverse.motor.getState().direction).toBe('ccw');
    const brake = await run(1, 1);
    expect(Math.abs(brake.motor.getState().rpm as number)).toBeLessThan(1);
  });

  it('warns when a PWM signal is wired to ENA while the jumper is fitted', async () => {
    const sim = new Simulation();
    addBoard(sim, await compileOrThrow(sketch(1, 0)));
    sim.addPart(new L298n('l298n', true, true));
    sim.connect('uno.5', 'l298n.ENA');
    sim.connect('uno.5V', 'l298n.12V');
    sim.connect('uno.GND.1', 'l298n.GND');
    sim.circuit.build();
    sim.runFor(ms(100));
    expect(warnings(sim)).toContain('l298n:ENA-jumper');
  });
});

describe('MFRC522 RFID', () => {
  const sketch = (key: string) => `
    #include <SPI.h>
    #include <MFRC522.h>
    MFRC522 rfid(10, 9);
    MFRC522::MIFARE_Key key;
    bool handled = false;
    void printHex(byte* b, byte n) { for (byte i = 0; i < n; i++) { if (b[i] < 0x10) Serial.print('0'); Serial.print(b[i], HEX); } Serial.println(); }
    void setup() {
      Serial.begin(9600); SPI.begin(); rfid.PCD_Init();
      byte k[6] = {${key}};
      for (byte i = 0; i < 6; i++) key.keyByte[i] = k[i];
      Serial.print("VER:"); Serial.println(rfid.PCD_ReadRegister(MFRC522::VersionReg), HEX);
    }
    void loop() {
      if (handled || !rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
      handled = true;
      Serial.print("UID:"); printHex(rfid.uid.uidByte, rfid.uid.size);
      MFRC522::StatusCode st = rfid.PCD_Authenticate(MFRC522::PICC_CMD_MF_AUTH_KEY_A, 4, &key, &(rfid.uid));
      Serial.print("AUTH:"); Serial.println(st == MFRC522::STATUS_OK ? "OK" : "FAIL");
      if (st != MFRC522::STATUS_OK) return;
      byte data[16] = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16};
      st = rfid.MIFARE_Write(4, data, 16);
      Serial.print("WRITE:"); Serial.println(st == MFRC522::STATUS_OK ? "OK" : "FAIL");
      byte buf[18]; byte size = sizeof(buf);
      st = rfid.MIFARE_Read(4, buf, &size);
      Serial.print("READ:");
      if (st == MFRC522::STATUS_OK) printHex(buf, 16); else Serial.println("FAIL");
      rfid.PICC_HaltA(); rfid.PCD_StopCrypto1();
    }`;

  async function setup(key: string, near = true) {
    const sim = new Simulation();
    const uno = addBoard(sim, await compileOrThrow(sketch(key)));
    const reader = sim.addPart(new Mfrc522('rfid'));
    const card = sim.addPart(new RfidCard('card', 'DE:AD:BE:EF', near));
    sim.connect('uno.10', 'rfid.SDA');
    sim.connect('uno.13', 'rfid.SCK');
    sim.connect('uno.11', 'rfid.MOSI');
    sim.connect('uno.12', 'rfid.MISO');
    sim.connect('uno.9', 'rfid.RST');
    sim.connect('uno.3.3V', 'rfid.3.3V');
    sim.connect('uno.GND.1', 'rfid.GND');
    sim.circuit.build();
    return { sim, uno, reader, card };
  }

  it('computes CRC_A like the standard (HLTA = 50 00 57 CD)', () => {
    const crc = crcA([0x50, 0x00]);
    expect([crc & 0xff, crc >> 8]).toEqual([0x57, 0xcd]);
  });

  it('reads the UID, authenticates with the default key, writes and reads back block 4', async () => {
    const { sim, uno, card } = await setup('0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF');
    sim.runFor(ms(600));
    expect(uno.serial()).toContain('VER:92');
    expect(uno.serial()).toContain('UID:DEADBEEF');
    expect(uno.serial()).toContain('AUTH:OK');
    expect(uno.serial()).toContain('WRITE:OK');
    expect(uno.serial()).toContain('READ:0102030405060708090A0B0C0D0E0F10');
    expect(card.block(4)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  });

  it('fails authentication with a wrong key', async () => {
    const { sim, uno } = await setup('1, 2, 3, 4, 5, 6');
    sim.runFor(ms(600));
    expect(uno.serial()).toContain('UID:DEADBEEF');
    expect(uno.serial()).toContain('AUTH:FAIL');
    expect(uno.serial()).not.toContain('WRITE:');
  });

  it('only sees the card once it is brought near', async () => {
    const { sim, uno, card } = await setup('0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF', false);
    sim.runFor(ms(300));
    expect(uno.serial()).not.toContain('UID:');
    card.handleInput('set', 1, 'near');
    sim.runFor(ms(400));
    expect(uno.serial()).toContain('UID:DEADBEEF');
  });
});

describe('NEO-6M GPS', () => {
  const sketch = `
    #include <TinyGPSPlus.h>
    TinyGPSPlus gps;
    bool done = false;
    void setup() { Serial.begin(9600); }
    void loop() {
      while (Serial.available()) gps.encode(Serial.read());
      if (!done && millis() > 3300) {
        done = true;
        Serial.print("VALID:"); Serial.println(gps.location.isValid());
        Serial.print("LAT:"); Serial.println(gps.location.lat(), 4);
        Serial.print("LNG:"); Serial.println(gps.location.lng(), 4);
        Serial.print("SAT:"); Serial.println(gps.satellites.value());
        Serial.print("ALT:"); Serial.println(gps.altitude.meters(), 1);
        Serial.print("SPD:"); Serial.println(gps.speed.kmph(), 1);
        Serial.print("DATE:"); Serial.print(gps.date.day()); Serial.print('/'); Serial.print(gps.date.month()); Serial.print('/'); Serial.println(gps.date.year());
        Serial.print("TIME:"); Serial.print(gps.time.hour()); Serial.print(':'); Serial.print(gps.time.minute()); Serial.print(':'); Serial.println(gps.time.second());
        Serial.print("BAD:"); Serial.println(gps.failedChecksum());
      }
    }`;

  async function run(fix: boolean) {
    const sim = new Simulation();
    const uno = addBoard(sim, await compileOrThrow(sketch));
    sim.addPart(
      new Neo6m('gps', { latitude: 41.0082, longitude: 28.9784, altitude: 40, speed: 36, satellites: 7, fix, startTime: new Date(Date.UTC(2026, 10, 24, 10, 20, 30)) }),
    );
    sim.connect('uno.0', 'gps.TX');
    sim.connect('uno.5V', 'gps.VCC');
    sim.connect('uno.GND.1', 'gps.GND');
    sim.circuit.build();
    sim.runFor(ms(3600));
    return uno.serial();
  }

  it('TinyGPSPlus decodes position, date, time, speed and satellites', async () => {
    const out = await run(true);
    expect(out).toContain('VALID:1');
    expect(out).toContain('LAT:41.0082');
    expect(out).toContain('LNG:28.9784');
    expect(out).toContain('SAT:7');
    expect(out).toContain('ALT:40.0');
    expect(out).toContain('SPD:36.0');
    expect(out).toContain('DATE:24/11/2026');
    expect(out).toMatch(/TIME:10:20:3[1-3]/);
    expect(out).toContain('BAD:0');
  });

  it('sends empty sentences without a fix', async () => {
    const out = await run(false);
    expect(out).toContain('VALID:0');
    expect(out).toContain('BAD:0');
  });
});

describe('SD card module', () => {
  it('SD.begin, file write/read and exists work; the file shows up in the state', async () => {
    const hex = await compileOrThrow(`
      #include <SPI.h>
      #include <SD.h>
      void setup() {
        Serial.begin(9600);
        if (!SD.begin(4)) { Serial.println("INIT:FAIL"); return; }
        Serial.println("INIT:OK");
        File f = SD.open("test.txt", FILE_WRITE);
        if (f) { f.println("hello sd"); f.close(); }
        Serial.print("EXISTS:"); Serial.println(SD.exists("test.txt"));
        Serial.print("MISSING:"); Serial.println(SD.exists("nope.txt"));
        f = SD.open("test.txt");
        Serial.print("SIZE:"); Serial.println(f.size());
        Serial.print("DATA:"); while (f.available()) Serial.write(f.read());
        f.close();
        Serial.println("END");
      }
      void loop() {}`);
    const sim = new Simulation();
    const uno = addBoard(sim, hex);
    const sd = sim.addPart(new SdCardModule('sd'));
    sim.connect('uno.4', 'sd.CS');
    sim.connect('uno.13', 'sd.SCK');
    sim.connect('uno.11', 'sd.MOSI');
    sim.connect('uno.12', 'sd.MISO');
    sim.connect('uno.5V', 'sd.VCC');
    sim.connect('uno.GND.1', 'sd.GND');
    sim.circuit.build();
    sim.runFor(ms(1500));
    const out = uno.serial();
    expect(out).toContain('INIT:OK');
    expect(out).toContain('EXISTS:1');
    expect(out).toContain('MISSING:0');
    expect(out).toContain('SIZE:10');
    expect(out).toContain('DATA:hello sd');
    expect(out).toContain('END');
    expect(sd.getState().files).toEqual([{ name: 'TEST.TXT', size: 10 }]);
  });

  it('reports INIT:FAIL when the module has no supply', async () => {
    const hex = await compileOrThrow(`
      #include <SPI.h>
      #include <SD.h>
      void setup() { Serial.begin(9600); Serial.println(SD.begin(4) ? "INIT:OK" : "INIT:FAIL"); }
      void loop() {}`);
    const sim = new Simulation();
    const uno = addBoard(sim, hex);
    sim.addPart(new SdCardModule('sd'));
    sim.connect('uno.4', 'sd.CS');
    sim.connect('uno.13', 'sd.SCK');
    sim.connect('uno.11', 'sd.MOSI');
    sim.connect('uno.12', 'sd.MISO');
    sim.circuit.build();
    sim.runFor(ms(3500));
    expect(uno.serial()).toContain('INIT:FAIL');
    expect(warnings(sim)).toContain('sd:unpowered');
  });
});

describe('ESP-01 (AT firmware)', () => {
  const helpers = `
    void drain(unsigned long t) { unsigned long s = millis(); while (millis() - s < t) while (Serial1.available()) Serial.write(Serial1.read()); }
    void cmd(const char* c, unsigned long wait) { Serial1.print(c); Serial1.print("\\r\\n"); drain(wait); }`;

  function wireEsp(sim: Simulation, esp: string, tx: string, rx: string) {
    sim.connect(tx, `${esp}.RX`);
    sim.connect(rx, `${esp}.TX`);
    sim.connect('mega.3.3V', `${esp}.VCC`);
    sim.connect('mega.3.3V', `${esp}.CH_PD`);
    sim.connect('mega.GND.1', `${esp}.GND`);
  }

  it('joins Wi-Fi and fetches JSON from the virtual web server (CIPSTART + CIPSEND + +IPD)', async () => {
    const hex = await compileOrThrow(
      `${helpers}
      void setup() {
        Serial.begin(115200); Serial1.begin(115200);
        drain(700);
        cmd("ATE0", 100); cmd("AT", 100); cmd("AT+CWMODE=1", 100);
        cmd("AT+CWLAP", 1000);
        cmd("AT+CWJAP=\\"HomeWiFi\\",\\"bad\\"", 1500);
        cmd("AT+CWJAP=\\"HomeWiFi\\",\\"12345678\\"", 1500);
        cmd("AT+CIFSR", 100);
        cmd("AT+CIPMUX=0", 100);
        cmd("AT+CIPSTART=\\"TCP\\",\\"api.example\\",80", 500);
        String req = "GET /data HTTP/1.1\\r\\nHost: api.example\\r\\n\\r\\n";
        Serial1.print("AT+CIPSEND="); Serial1.print(req.length()); Serial1.print("\\r\\n"); drain(200);
        Serial1.print(req); drain(600);
        Serial.println("#END");
      }
      void loop() {}`,
      MEGA,
    );
    const sim = new Simulation();
    const mega = addBoard(sim, hex, ARDUINO_MEGA, 'mega');
    const esp = sim.addPart(new Esp01('esp'));
    wireEsp(sim, 'esp', 'mega.18', 'mega.19');
    sim.circuit.build();
    sim.runFor(ms(7500));
    const out = mega.serial();
    expect(out).toContain('ready');
    expect(out).toMatch(/\r\nOK\r\n/);
    expect(out).toContain('+CWLAP:(3,"HomeWiFi"');
    expect(out).toContain('+CWJAP:2');
    expect(out).toContain('FAIL');
    expect(out).toContain('WIFI GOT IP');
    expect(out).toContain('+CIFSR:STAIP,"192.168.1.100"');
    expect(out).toContain('CONNECT');
    expect(out).toContain('SEND OK');
    expect(out).toMatch(/\+IPD,\d+:HTTP\/1\.1 200 OK/);
    expect(out).toContain('"source":"virtual-api"');
    expect(out).toContain('CLOSED');
    expect(out).toContain('#END');
    expect(esp.getState().ip).toBe('192.168.1.100');
  });

  it('AT+UART_DEF switches to 9600 baud', async () => {
    const hex = await compileOrThrow(
      `${helpers}
      void setup() {
        Serial.begin(115200); Serial1.begin(115200);
        drain(700);
        cmd("AT+UART_DEF=9600,8,1,0,0", 300);
        Serial1.end(); Serial1.begin(9600);
        cmd("AT+GMR", 400);
        Serial.println("#END");
      }
      void loop() {}`,
      MEGA,
    );
    const sim = new Simulation();
    const mega = addBoard(sim, hex, ARDUINO_MEGA, 'mega');
    const esp = sim.addPart(new Esp01('esp'));
    wireEsp(sim, 'esp', 'mega.18', 'mega.19');
    sim.circuit.build();
    sim.runFor(ms(2000));
    expect(esp.getState().baud).toBe(9600);
    expect(mega.serial()).toContain('AT version:');
    expect(mega.serial()).toContain('#END');
  });

  it('two ESP-01 modules talk TCP over the shared virtual network', async () => {
    const hex = await compileOrThrow(
      `
      String a, b;
      void drain(unsigned long t) {
        unsigned long s = millis();
        while (millis() - s < t) {
          while (Serial1.available()) a += (char)Serial1.read();
          while (Serial2.available()) b += (char)Serial2.read();
        }
      }
      void both(const char* c, unsigned long wait) { Serial1.print(c); Serial1.print("\\r\\n"); Serial2.print(c); Serial2.print("\\r\\n"); drain(wait); }
      void setup() {
        Serial.begin(115200); Serial1.begin(115200); Serial2.begin(115200);
        drain(700);
        both("ATE0", 100); both("AT+CWMODE=1", 100);
        both("AT+CWJAP=\\"HomeWiFi\\",\\"12345678\\"", 1600);
        Serial1.print("AT+CIPMUX=1\\r\\n"); drain(100);
        Serial1.print("AT+CIPSERVER=1,80\\r\\n"); drain(100);
        Serial2.print("AT+CIPSTART=\\"TCP\\",\\"192.168.1.100\\",80\\r\\n"); drain(500);
        Serial2.print("AT+CIPSEND=5\\r\\n"); drain(100);
        Serial2.print("hello"); drain(300);
        Serial1.print("AT+CIPSEND=0,5\\r\\n"); drain(100);
        Serial1.print("world"); drain(300);
        Serial.println("A=" + a);
        Serial.println("B=" + b);
        Serial.println("#END");
      }
      void loop() {}`,
      MEGA,
    );
    const sim = new Simulation();
    const mega = addBoard(sim, hex, ARDUINO_MEGA, 'mega');
    const espA = sim.addPart(new Esp01('espA'));
    const espB = sim.addPart(new Esp01('espB'));
    wireEsp(sim, 'espA', 'mega.18', 'mega.19');
    wireEsp(sim, 'espB', 'mega.16', 'mega.17');
    sim.circuit.build();
    sim.runFor(ms(4600));
    const out = mega.serial();
    expect(out).toContain('#END');
    expect(espA.getState().ip).toBe('192.168.1.100');
    expect(espB.getState().ip).toBe('192.168.1.101');
    expect(out).toContain('0,CONNECT');
    expect(out).toContain('+IPD,0,5:hello');
    expect(out).toContain('+IPD,5:world');
  });

  it('warns when VCC is wired to 5V and when CH_PD is left floating', async () => {
    const hex = await compileOrThrow('void setup() {} void loop() {}');
    const sim = new Simulation();
    addBoard(sim, hex);
    sim.addPart(new Esp01('esp'));
    sim.connect('uno.5V', 'esp.VCC');
    sim.connect('uno.GND.1', 'esp.GND');
    sim.circuit.build();
    sim.runFor(ms(50));
    expect(warnings(sim)).toContain('esp:overvoltage');
    expect(warnings(sim)).toContain('esp:chpd');
  });
});
