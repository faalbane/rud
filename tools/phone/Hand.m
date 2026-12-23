// A pair of hands for the simulator: a UI test that never tests anything, but does what it is told until it is told to stop. Orders lie as files in /tmp/hand (the simulator sees the Mac's disk):
//   order-<n>.json  { "fingers": [[[seconds, x, y], ...], ...] }  every finger goes down at its first point and up at its last; points of the screen, several fingers at once
//                   { "turn": 1 upright, 3 on its left side, 4 on its right side }, { "home": seconds, "back": "bundle id" }, { "lock": seconds }, { "end": true }
//                   { "close": "bundle id" }  a hint of the app's own that lies over the page (Safari shows one on a new phone, right above BURN): its cross; "none" if there is no such thing
//   done-<n>.json   what became of it
#import <XCTest/XCTest.h>

// Not in Apple's headers: the only way to have two fingers do two things at once.
@interface XCPointerEventPath : NSObject
- (instancetype)initForTouchAtPoint:(CGPoint)point offset:(double)seconds;
- (void)moveToPoint:(CGPoint)point atOffset:(double)seconds;
- (void)liftUpAtOffset:(double)seconds;
@end
@interface XCSynthesizedEventRecord : NSObject
- (instancetype)initWithName:(NSString *)name interfaceOrientation:(NSInteger)orientation;
- (void)addPointerEventPath:(XCPointerEventPath *)path;
- (BOOL)synthesizeWithError:(NSError **)error;
@end
@interface XCUIDevice (Hidden)
- (void)pressLockButton;
@end

@interface Hand : XCTestCase
@end
@implementation Hand
- (void)testHand {
  self.continueAfterFailure = YES; NSString *dir = @"/tmp/hand"; [@"{}" writeToFile:[dir stringByAppendingPathComponent:@"ready"] atomically:YES encoding:NSUTF8StringEncoding error:nil];
  for (int n = 0;;) @autoreleasepool {
    NSData *d = [NSData dataWithContentsOfFile:[dir stringByAppendingFormat:@"/order-%d.json", n]]; if (!d) { [[NSRunLoop currentRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.03]]; continue; }
    NSDictionary *o = [NSJSONSerialization JSONObjectWithData:d options:0 error:nil]; NSString *said = @"ok"; NSError *e = nil;
    @try {
      if (o[@"fingers"]) {
        XCSynthesizedEventRecord *r = [[NSClassFromString(@"XCSynthesizedEventRecord") alloc] initWithName:@"hand" interfaceOrientation:1] /* points of the upright screen, however the phone lies: phone.mjs turns them */;
        for (NSArray *f in o[@"fingers"]) {
          XCPointerEventPath *p = nil; double t = 0; for (NSArray *k in f) { t = [k[0] doubleValue]; CGPoint at = CGPointMake([k[1] doubleValue], [k[2] doubleValue]); if (p) [p moveToPoint:at atOffset:t]; else p = [[NSClassFromString(@"XCPointerEventPath") alloc] initForTouchAtPoint:at offset:t]; }
          [p liftUpAtOffset:t + 0.01]; [r addPointerEventPath:p];
        }
        if (![r synthesizeWithError:&e]) said = e.localizedDescription ?: @"refused";
      }
      if (o[@"close"]) { XCUIElement *b = [[[XCUIApplication alloc] initWithBundleIdentifier:o[@"close"]].buttons matchingPredicate:[NSPredicate predicateWithFormat:@"label IN[c] {'close', 'dismiss', 'close tip', 'dismiss tip', 'dismiss popup'}"]].firstMatch; if ([b waitForExistenceWithTimeout:6]) [b tap]; else said = @"none"; }
      if (o[@"turn"]) { XCUIDevice.sharedDevice.orientation = [o[@"turn"] integerValue]; }
      if (o[@"home"]) { [XCUIDevice.sharedDevice pressButton:XCUIDeviceButtonHome]; [NSThread sleepForTimeInterval:[o[@"home"] doubleValue]]; [[[XCUIApplication alloc] initWithBundleIdentifier:o[@"back"]] activate]; }
      if (o[@"lock"]) { [XCUIDevice.sharedDevice pressLockButton]; [NSThread sleepForTimeInterval:[o[@"lock"] doubleValue]]; [XCUIDevice.sharedDevice pressLockButton]; }
    } @catch (NSException *x) { said = x.reason ?: x.name; }
    NSData *a = [NSJSONSerialization dataWithJSONObject:@{ @"said": said } options:0 error:nil]; [a writeToFile:[dir stringByAppendingFormat:@"/done-%d.json", n++] atomically:YES]; if (o[@"end"]) return;
  }
}
@end
