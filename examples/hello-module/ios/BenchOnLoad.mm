#import <Foundation/Foundation.h>

#include "HybridBench.hpp"

@interface BloodHelloBenchOnLoad : NSObject
@end

@implementation BloodHelloBenchOnLoad

+ (void)load {
  margelo::nitro::blood::registerBench();
}

@end
